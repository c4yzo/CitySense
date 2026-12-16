import 'package:flutter/foundation.dart';

class ApiConfig {
  /// Full URL override, e.g. `--dart-define=API_BASE_URL=http://192.168.1.10:5000`.
  static const String _envBaseUrl = String.fromEnvironment('API_BASE_URL');

  /// Laptop's local Wi-Fi/LAN IP for physical Android devices on the same network.
  /// Override at build/run time with `--dart-define=LAN_HOST=<your-laptop-ip>`.
  static const String _envLanHost = String.fromEnvironment(
    'LAN_HOST',
    defaultValue: '172.16.33.175',
  );

  static const String _envPort = String.fromEnvironment(
    'API_PORT',
    defaultValue: '5000',
  );

  /// Set `--dart-define=USE_EMULATOR=true` when testing on an Android emulator.
  static const bool _useEmulator = bool.fromEnvironment('USE_EMULATOR');

  static String get baseUrl {
    if (_envBaseUrl.isNotEmpty) {
      return _envBaseUrl;
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      final host = _useEmulator ? '10.0.2.2' : _envLanHost;
      return 'http://$host:$_envPort';
    }
    return 'http://127.0.0.1:$_envPort';
  }
}
