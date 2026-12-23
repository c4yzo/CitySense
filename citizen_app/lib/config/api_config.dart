import 'package:flutter/foundation.dart';

class ApiConfig {
  /// Laptop's local Wi-Fi/LAN IP for physical Android devices on the same network.
  /// Pass at run/build time with `--dart-define=LAN_HOST=<current-laptop-ip>`.
  static const String _envLanHost = String.fromEnvironment('LAN_HOST');

  /// Optional full URL override, e.g. `--dart-define=API_BASE_URL=http://192.168.1.39:5000`.
  /// Ignored on Android when `LAN_HOST` or `USE_EMULATOR=true` is explicitly provided.
  static const String _envBaseUrl = String.fromEnvironment('API_BASE_URL');

  static const String _envPort = String.fromEnvironment(
    'API_PORT',
    defaultValue: '5000',
  );

  /// Set `--dart-define=USE_EMULATOR=true` when testing on an Android emulator.
  static const bool _useEmulator = bool.fromEnvironment('USE_EMULATOR');

  static String get baseUrl {
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      if (_envLanHost.isNotEmpty) {
        return 'http://$_envLanHost:$_envPort';
      }
      if (_useEmulator) {
        return 'http://10.0.2.2:$_envPort';
      }
      if (_envBaseUrl.isNotEmpty) {
        return _envBaseUrl;
      }
      // Works with `adb reverse tcp:5000 tcp:5000` when no LAN_HOST is supplied.
      return 'http://127.0.0.1:$_envPort';
    }

    if (_envBaseUrl.isNotEmpty) {
      return _envBaseUrl;
    }
    return 'http://127.0.0.1:$_envPort';
  }
}
