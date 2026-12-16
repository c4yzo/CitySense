import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:geocoding/geocoding.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;

class LocationResult {
  const LocationResult({
    required this.latitude,
    required this.longitude,
    this.locality,
    this.district,
  });

  final double latitude;
  final double longitude;
  final String? locality;
  final String? district;

  String get displayLabel {
    final parts = <String>[
      if (locality != null && locality!.trim().isNotEmpty) locality!.trim(),
      if (district != null &&
          district!.trim().isNotEmpty &&
          district!.trim() != locality?.trim())
        district!.trim(),
    ];
    final coords = '${latitude.toStringAsFixed(5)}, ${longitude.toStringAsFixed(5)}';
    if (parts.isEmpty) {
      return coords;
    }
    return '${parts.join(', ')} ($coords)';
  }
}

class LocationException implements Exception {
  const LocationException(
    this.message, {
    this.isServiceDisabled = false,
    this.isPermissionDeniedForever = false,
  });

  final String message;
  final bool isServiceDisabled;
  final bool isPermissionDeniedForever;

  @override
  String toString() => message;
}

class LocationService {
  LocationService({
    http.Client? httpClient,
    Future<LocationResult> Function()? mockFetcher,
  })  : _httpClient = httpClient ?? http.Client(),
        _mockFetcher = mockFetcher;

  final http.Client _httpClient;
  final Future<LocationResult> Function()? _mockFetcher;

  Future<LocationResult> fetchCurrentLocation() async {
    if (_mockFetcher != null) {
      return _mockFetcher();
    }

    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      throw const LocationException(
        'Location services are disabled. Please turn on GPS.',
        isServiceDisabled: true,
      );
    }

    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) {
        throw const LocationException(
          'Location permission denied. Allow GPS access to tag your issue.',
        );
      }
    }

    if (permission == LocationPermission.deniedForever) {
      throw const LocationException(
        'Location permission permanently denied. Enable it in device settings.',
        isPermissionDeniedForever: true,
      );
    }

    late final Position position;
    try {
      position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
    } catch (_) {
      throw const LocationException(
        'Unable to read current GPS position. Tap refresh to retry.',
      );
    }

    final resolved = await _reverseGeocode(position.latitude, position.longitude);
    return LocationResult(
      latitude: position.latitude,
      longitude: position.longitude,
      locality: resolved.locality,
      district: resolved.district,
    );
  }

  Future<({String? locality, String? district})> _reverseGeocode(
    double latitude,
    double longitude,
  ) async {
    final isMobile = !kIsWeb &&
        (defaultTargetPlatform == TargetPlatform.android ||
            defaultTargetPlatform == TargetPlatform.iOS);

    if (isMobile) {
      try {
        final placemarks = await Geocoding().placemarkFromCoordinates(
          latitude,
          longitude,
        );
        if (placemarks.isNotEmpty) {
          final place = placemarks.first;
          final locality = _firstNonEmpty([
            place.subLocality,
            place.locality,
            place.name,
          ]);
          final district = _firstNonEmpty([
            place.subAdministrativeArea,
            place.administrativeArea,
            place.locality,
          ]);
          if (locality != null || district != null) {
            return (locality: locality, district: district);
          }
        }
      } catch (_) {
        // Fall through to lightweight web reverse-geocoding fallback.
      }
    }

    try {
      final uri = Uri.parse(
        'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=$latitude&lon=$longitude',
      );
      final response = await _httpClient.get(
        uri,
        headers: const {'User-Agent': 'CitySense-CitizenApp/1.0'},
      ).timeout(const Duration(seconds: 4));

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        if (data is Map<String, dynamic>) {
          final address = data['address'];
          if (address is Map<String, dynamic>) {
            final locality = _firstNonEmpty([
              address['suburb']?.toString(),
              address['neighbourhood']?.toString(),
              address['town']?.toString(),
              address['city']?.toString(),
              address['village']?.toString(),
            ]);
            final district = _firstNonEmpty([
              address['state_district']?.toString(),
              address['county']?.toString(),
              address['city']?.toString(),
              address['state']?.toString(),
            ]);
            return (locality: locality, district: district);
          }
        }
      }
    } catch (_) {
      // Reverse geocoding is optional; coordinates are still sufficient.
    }

    return (locality: null, district: null);
  }

  String? _firstNonEmpty(List<String?> candidates) {
    for (final candidate in candidates) {
      if (candidate != null && candidate.trim().isNotEmpty) {
        return candidate.trim();
      }
    }
    return null;
  }
}
