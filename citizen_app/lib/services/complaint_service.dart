import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';

import '../config/api_config.dart';
import '../models/complaint.dart';
import 'auth_service.dart';

class ComplaintException implements Exception {
  const ComplaintException(this.message);

  final String message;

  @override
  String toString() => message;
}

class SubmitComplaintResult {
  const SubmitComplaintResult({
    required this.complaint,
    required this.isDuplicateMerged,
    required this.reportCount,
    required this.message,
  });

  final ComplaintItem complaint;
  final bool isDuplicateMerged;
  final int reportCount;
  final String message;
}

class ComplaintService {
  ComplaintService({
    required AuthService authService,
    http.Client? client,
    String? baseUrl,
  })  : _authService = authService,
        _client = client ?? http.Client(),
        _baseUrl = baseUrl ?? ApiConfig.baseUrl;

  final AuthService _authService;
  final http.Client _client;
  final String _baseUrl;

  String get baseUrl => _baseUrl;

  String? resolveMediaUrl(String? path) {
    if (path == null || path.trim().isEmpty) return null;
    if (path.startsWith('http://') || path.startsWith('https://')) {
      return path;
    }
    return '$_baseUrl$path';
  }

  Map<String, dynamic> _decodeBody(String rawBody) {
    if (rawBody.isEmpty) return <String, dynamic>{};
    try {
      final decoded = jsonDecode(rawBody);
      return decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  Future<Map<String, String>> _authHeaders() async {
    final token = await _authService.getStoredToken();
    if (token == null || token.isEmpty) {
      throw const ComplaintException('Session expired. Please sign in again.');
    }
    return {'Authorization': 'Bearer $token'};
  }

  MediaType _resolveMediaType(String filename) {
    final lower = filename.toLowerCase();
    if (lower.endsWith('.png')) return MediaType('image', 'png');
    if (lower.endsWith('.webp')) return MediaType('image', 'webp');
    if (lower.endsWith('.heic')) return MediaType('image', 'heic');
    return MediaType('image', 'jpeg');
  }

  /// Fetch active provisional complaint categories from backend config.
  Future<List<ComplaintCategory>> fetchCategories() async {
    late final http.Response response;
    try {
      response = await _client.get(Uri.parse('$_baseUrl/api/categories'));
    } catch (_) {
      throw const ComplaintException('Unable to load categories from server.');
    }

    final data = _decodeBody(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ComplaintException(
        (data['message'] ?? 'Failed to load categories.').toString(),
      );
    }

    final rawList = data['categories'];
    if (rawList is! List) return const [];
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(ComplaintCategory.fromJson)
        .toList();
  }

  /// Phase 1 stateless detection: send captured photo bytes for instant AI category suggestion.
  Future<AiDetectionResult> detectCategory({
    required Uint8List imageBytes,
    required String filename,
  }) async {
    final headers = await _authHeaders();
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('$_baseUrl/api/complaints/detect-category'),
    );

    request.headers.addAll(headers);
    request.files.add(
      http.MultipartFile.fromBytes(
        'photo',
        imageBytes,
        filename: filename,
        contentType: _resolveMediaType(filename),
      ),
    );

    try {
      final streamed = await _client.send(request);
      final response = await http.Response.fromStream(streamed);
      final data = _decodeBody(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return AiDetectionResult.fromJson(data);
      }
    } catch (_) {
      // Fail open so manual selection remains available even if detection request fails.
    }

    return const AiDetectionResult(
      predictedCategory: null,
      confidence: 0,
      detectionStatus: 'SERVER_UNREACHABLE',
    );
  }

  /// Submit a multipart complaint (photo + GPS coordinates + category + description).
  Future<SubmitComplaintResult> submitComplaint({
    required Uint8List imageBytes,
    required String filename,
    required String description,
    required String category,
    required double longitude,
    required double latitude,
    String? district,
    String? locality,
    String? aiDetectionToken,
  }) async {
    final headers = await _authHeaders();
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('$_baseUrl/api/complaints'),
    );

    request.headers.addAll(headers);
    request.fields['description'] = description.trim();
    request.fields['category'] = category;
    request.fields['longitude'] = longitude.toString();
    request.fields['latitude'] = latitude.toString();
    if (district != null && district.trim().isNotEmpty) {
      request.fields['district'] = district.trim();
    }
    if (locality != null && locality.trim().isNotEmpty) {
      request.fields['locality'] = locality.trim();
    }
    if (aiDetectionToken != null && aiDetectionToken.isNotEmpty) {
      request.fields['aiDetectionToken'] = aiDetectionToken;
    }

    request.files.add(
      http.MultipartFile.fromBytes(
        'photo',
        imageBytes,
        filename: filename,
        contentType: _resolveMediaType(filename),
      ),
    );

    late final http.Response response;
    try {
      final streamed = await _client.send(request);
      response = await http.Response.fromStream(streamed);
    } catch (_) {
      throw const ComplaintException('Failed to upload report. Check your connection.');
    }

    final data = _decodeBody(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ComplaintException(
        (data['message'] ?? 'Failed to submit complaint.').toString(),
      );
    }

    final complaintJson = data['complaint'];
    if (complaintJson is! Map<String, dynamic>) {
      throw const ComplaintException('Unexpected response from server.');
    }
    final complaint = ComplaintItem.fromJson(complaintJson);
    return SubmitComplaintResult(
      complaint: complaint,
      isDuplicateMerged: data['isDuplicateMerged'] == true,
      reportCount: (data['reportCount'] as num?)?.toInt() ?? complaint.reportCount,
      message: (data['message'] ?? '').toString(),
    );
  }

  /// Fetch all complaints submitted by (or merged for) the logged-in citizen.
  Future<List<ComplaintItem>> fetchMyComplaints() async {
    final headers = await _authHeaders();
    late final http.Response response;
    try {
      response = await _client.get(
        Uri.parse('$_baseUrl/api/complaints/mine'),
        headers: headers,
      );
    } catch (_) {
      throw const ComplaintException('Unable to load your reports.');
    }

    final data = _decodeBody(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ComplaintException(
        (data['message'] ?? 'Failed to fetch reports.').toString(),
      );
    }

    final rawList = data['complaints'];
    if (rawList is! List) return const [];
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(ComplaintItem.fromJson)
        .toList();
  }

  /// Fetch full details for a single complaint by ID.
  Future<ComplaintItem> fetchComplaintDetail(String complaintId) async {
    final headers = await _authHeaders();
    late final http.Response response;
    try {
      response = await _client.get(
        Uri.parse('$_baseUrl/api/complaints/$complaintId'),
        headers: headers,
      );
    } catch (_) {
      throw const ComplaintException('Unable to load complaint details.');
    }

    final data = _decodeBody(response.body);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ComplaintException(
        (data['message'] ?? 'Failed to load complaint details.').toString(),
      );
    }

    final complaintJson = data['complaint'];
    if (complaintJson is! Map<String, dynamic>) {
      throw const ComplaintException('Unexpected response from server.');
    }
    return ComplaintItem.fromJson(complaintJson);
  }
}
