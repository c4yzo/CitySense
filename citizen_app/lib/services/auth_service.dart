import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../config/api_config.dart';

class CitizenUser {
  const CitizenUser({
    required this.id,
    required this.name,
    required this.email,
    required this.isVerified,
  });

  final String id;
  final String name;
  final String email;
  final bool isVerified;

  factory CitizenUser.fromJson(Map<String, dynamic> json) {
    return CitizenUser(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      isVerified: json['isVerified'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'email': email,
        'isVerified': isVerified,
      };
}

class AuthException implements Exception {
  const AuthException(
    this.message, {
    this.needsVerification = false,
    this.email,
    this.expiresInMinutes = 10,
    this.delivery = 'smtp',
  });

  final String message;
  final bool needsVerification;
  final String? email;
  final int expiresInMinutes;
  final String delivery;

  @override
  String toString() => message;
}

class AuthService {
  AuthService({
    http.Client? client,
    String? baseUrl,
  })  : _client = client ?? http.Client(),
        _baseUrl = baseUrl ?? ApiConfig.baseUrl;

  static const _tokenKey = 'citysense_citizen_token';
  static const _userKey = 'citysense_citizen_user';

  final http.Client _client;
  final String _baseUrl;

  Uri _endpoint(String path) => Uri.parse('$_baseUrl/api/auth/citizen$path');

  Future<Map<String, dynamic>> _postJson(
    String path,
    Map<String, dynamic> body,
  ) async {
    late final http.Response response;
    try {
      response = await _client.post(
        _endpoint(path),
        headers: const {'Content-Type': 'application/json'},
        body: jsonEncode(body),
      );
    } catch (_) {
      throw const AuthException('Unable to reach CitySense server. Check your connection.');
    }

    final data = _decodeBody(response.body);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return data;
    }

    throw AuthException(
      (data['message'] ?? 'Request failed (${response.statusCode}).').toString(),
      needsVerification: data['needsVerification'] == true,
      email: data['email']?.toString(),
      expiresInMinutes: (data['expiresInMinutes'] as num?)?.toInt() ?? 10,
      delivery: (data['delivery'] ?? 'smtp').toString(),
    );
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

  Future<void> _persistSession(String token, CitizenUser user) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, token);
    await prefs.setString(_userKey, jsonEncode(user.toJson()));
  }

  Future<String?> getStoredToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_tokenKey);
  }

  /// Initiate citizen registration and trigger verification OTP email.
  Future<({String email, int expiresInMinutes, String delivery})> register({
    required String name,
    required String email,
    required String password,
  }) async {
    final data = await _postJson('/register', {
      'name': name.trim(),
      'email': email.trim(),
      'password': password,
    });

    return (
      email: (data['email'] ?? email.trim()).toString(),
      expiresInMinutes: (data['expiresInMinutes'] as num?)?.toInt() ?? 10,
      delivery: (data['delivery'] ?? 'smtp').toString(),
    );
  }

  Future<CitizenUser> _completeSessionAuth(
    String path,
    Map<String, dynamic> body,
  ) async {
    final data = await _postJson(path, body);
    final token = data['token']?.toString();
    final userJson = data['citizen'];
    if (token == null || token.isEmpty || userJson is! Map<String, dynamic>) {
      throw const AuthException('Invalid authentication response from server.');
    }

    final user = CitizenUser.fromJson(userJson);
    await _persistSession(token, user);
    return user;
  }

  /// Verify 6-digit OTP, activate account, and persist session token.
  Future<CitizenUser> verifyOtp({
    required String email,
    required String otp,
  }) {
    return _completeSessionAuth('/verify-otp', {
      'email': email.trim(),
      'otp': otp.trim(),
    });
  }

  /// Request a fresh OTP for an unverified citizen email.
  Future<({int expiresInMinutes, String delivery})> resendOtp({
    required String email,
  }) async {
    final data = await _postJson('/resend-otp', {'email': email.trim()});
    return (
      expiresInMinutes: (data['expiresInMinutes'] as num?)?.toInt() ?? 10,
      delivery: (data['delivery'] ?? 'smtp').toString(),
    );
  }

  /// Log in an existing verified citizen and persist session token.
  Future<CitizenUser> login({
    required String email,
    required String password,
  }) {
    return _completeSessionAuth('/login', {
      'email': email.trim(),
      'password': password,
    });
  }

  /// Validate any stored session token on app startup.
  Future<CitizenUser?> restoreSession() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString(_tokenKey);
    if (token == null || token.isEmpty) {
      return null;
    }

    try {
      final response = await _client.get(
        _endpoint('/me'),
        headers: {'Authorization': 'Bearer $token'},
      );

      if (response.statusCode == 200) {
        final data = _decodeBody(response.body);
        final userJson = data['citizen'];
        if (userJson is Map<String, dynamic>) {
          final user = CitizenUser.fromJson(userJson);
          await _persistSession(token, user);
          return user;
        }
      }

      if (response.statusCode == 401 || response.statusCode == 403) {
        await logout();
        return null;
      }
    } catch (_) {
      // If offline during splash check, clear or fall back to cached user?
      // Returning null forces clean re-validation when server is unreachable,
      // or cached user could be returned; for Step 1 auth verification, verify online
      // and fall back to cached profile only if present.
      final rawUser = prefs.getString(_userKey);
      if (rawUser != null && rawUser.isNotEmpty) {
        try {
          return CitizenUser.fromJson(jsonDecode(rawUser) as Map<String, dynamic>);
        } catch (_) {
          return null;
        }
      }
    }

    return null;
  }

  /// Clear stored citizen session credentials.
  Future<void> logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
    await prefs.remove(_userKey);
  }
}
