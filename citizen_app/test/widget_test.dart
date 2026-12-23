import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:citysense_citizen/config/api_config.dart';
import 'package:citysense_citizen/main.dart';
import 'package:citysense_citizen/screens/report_issue_screen.dart';
import 'package:citysense_citizen/services/auth_service.dart';
import 'package:citysense_citizen/services/complaint_service.dart';
import 'package:citysense_citizen/services/location_service.dart';

// Valid 1x1 PNG bytes for Image.memory and Image.network in widget tests.
final Uint8List _tinyPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
);

class _FakeImageHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) {
    return _FakeHttpClient();
  }
}

class _FakeHttpClient implements HttpClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  bool autoUncompress = true;

  @override
  Future<HttpClientRequest> getUrl(Uri url) async => _FakeHttpClientRequest();
}

class _FakeHttpClientRequest implements HttpClientRequest {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  final HttpHeaders headers = _FakeHttpHeaders();

  @override
  Future<HttpClientResponse> close() async => _FakeHttpClientResponse();
}

class _FakeHttpHeaders implements HttpHeaders {
  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _FakeHttpClientResponse extends Stream<List<int>>
    implements HttpClientResponse {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  int get statusCode => 200;

  @override
  int get contentLength => _tinyPng.length;

  @override
  HttpClientResponseCompressionState get compressionState =>
      HttpClientResponseCompressionState.notCompressed;

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) {
    return Stream<List<int>>.fromIterable([_tinyPng]).listen(
      onData,
      onError: onError,
      onDone: onDone,
      cancelOnError: cancelOnError,
    );
  }
}

void main() {
  setUpAll(() {
    HttpOverrides.global = _FakeImageHttpOverrides();
  });

  testWidgets('Routes unauthenticated user to Login, then completes Register -> OTP -> Home', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({});

    final mockClient = MockClient((request) async {
      if (request.url.path == '/api/auth/citizen/register') {
        return http.Response(
          jsonEncode({
            'message': 'Verification OTP sent to your email.',
            'email': 'asha@example.com',
            'expiresInMinutes': 10,
            'delivery': 'smtp',
          }),
          201,
        );
      }
      if (request.url.path == '/api/auth/citizen/verify-otp') {
        return http.Response(
          jsonEncode({
            'token': 'mock-citizen-jwt',
            'citizen': {
              'id': 'c1',
              'name': 'Asha Nair',
              'email': 'asha@example.com',
              'isVerified': true,
            },
          }),
          200,
        );
      }
      if (request.url.path == '/api/complaints/mine') {
        return http.Response(jsonEncode({'complaints': []}), 200);
      }
      return http.Response(jsonEncode({'message': 'Not found'}), 404);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final complaintService = ComplaintService(
      authService: authService,
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final locationService = LocationService(
      mockFetcher: () async => const LocationResult(
        latitude: 8.5241,
        longitude: 76.9366,
        locality: 'Palayam',
        district: 'Thiruvananthapuram',
      ),
    );

    await tester.pumpWidget(
      CitySenseCitizenApp(
        authService: authService,
        complaintService: complaintService,
        locationService: locationService,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('CitySense Citizen'), findsOneWidget);

    await tester.tap(find.text('New to CitySense? Create an account'));
    await tester.pumpAndSettle();

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Asha Nair');
    await tester.enterText(fields.at(1), 'asha@example.com');
    await tester.enterText(fields.at(2), 'Password123');
    await tester.tap(find.text('Send Verification OTP'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextFormField), '123456');
    await tester.tap(find.text('Verify & Continue'));
    await tester.pumpAndSettle();

    expect(find.text('Welcome, Asha Nair'), findsOneWidget);
    expect(find.text('Report Issue'), findsOneWidget);
    expect(await authService.getStoredToken(), 'mock-citizen-jwt');
  });

  testWidgets('Restores session, renders My Reports, opens Complaint Detail, and logs out', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({
      'citysense_citizen_token': 'saved-jwt',
    });

    final sampleComplaint = {
      'id': 'comp-1',
      'description': 'Deep pothole near bus stand',
      'userCategory': 'pothole',
      'categoryLabel': 'Pothole / Road Damage',
      'aiVerificationStatus': 'AI_ACCEPTED',
      'isCategoryConfirmed': true,
      'location': {
        'type': 'Point',
        'coordinates': [76.9492, 8.5061],
      },
      'district': 'Thiruvananthapuram',
      'locality': 'MG Road',
      'beforeImageUrl': '/uploads/complaints/sample.png',
      'reportCount': 2,
      'severityScore': 25,
      'assignedDepartment': 'PWD',
      'status': 'Pending',
      'createdAt': '2026-12-11T09:00:00.000Z',
    };

    final mockClient = MockClient((request) async {
      if (request.url.path == '/api/auth/citizen/me') {
        return http.Response(
          jsonEncode({
            'citizen': {
              'id': 'c2',
              'name': 'Rahul Menon',
              'email': 'rahul@example.com',
              'isVerified': true,
            },
          }),
          200,
        );
      }
      if (request.url.path == '/api/complaints/mine') {
        return http.Response(
          jsonEncode({'complaints': [sampleComplaint]}),
          200,
        );
      }
      if (request.url.path == '/api/complaints/comp-1') {
        return http.Response(
          jsonEncode({'complaint': sampleComplaint}),
          200,
        );
      }
      return http.Response(jsonEncode({'message': 'Unauthorized'}), 401);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final complaintService = ComplaintService(
      authService: authService,
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final locationService = LocationService(
      mockFetcher: () async => const LocationResult(
        latitude: 8.5061,
        longitude: 76.9492,
        locality: 'MG Road',
        district: 'Thiruvananthapuram',
      ),
    );

    await tester.pumpWidget(
      CitySenseCitizenApp(
        authService: authService,
        complaintService: complaintService,
        locationService: locationService,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Welcome, Rahul Menon'), findsOneWidget);

    await tester.tap(find.text('My Reports'));
    await tester.pumpAndSettle();

    expect(find.text('Pothole / Road Damage'), findsOneWidget);
    expect(find.text('PWD'), findsOneWidget);
    expect(find.text('Pending'), findsOneWidget);
    expect(find.text('AI Verified'), findsOneWidget);
    expect(find.text('2 reports'), findsOneWidget);

    await tester.tap(find.text('Deep pothole near bus stand'));
    await tester.pumpAndSettle();

    expect(find.text('Complaint Detail'), findsOneWidget);
    expect(find.text('Reported Photo (Before)'), findsOneWidget);
    expect(find.text('Resolution Timeline'), findsOneWidget);
    expect(find.text('After-Resolution Proof'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.logout));
    await tester.pumpAndSettle();

    expect(find.text('CitySense Citizen'), findsOneWidget);
    expect(await authService.getStoredToken(), isNull);
  });

  testWidgets('ReportIssueScreen auto-detects on capture, supports manual override, and submits token', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({
      'citysense_citizen_token': 'saved-jwt',
    });

    String? capturedAuth;
    String? capturedBodyText;

    final mockClient = MockClient((request) async {
      if (request.url.path == '/api/categories') {
        return http.Response(
          jsonEncode({
            'categories': [
              {
                'key': 'pothole',
                'label': 'Pothole / Road Damage',
                'department': 'PWD',
              },
              {
                'key': 'streetlight',
                'label': 'Streetlight / Electrical Issue',
                'department': 'KSEB',
              },
            ],
          }),
          200,
        );
      }
      if (request.url.path == '/api/complaints/detect-category' &&
          request.method == 'POST') {
        return http.Response(
          jsonEncode({
            'predictedCategory': 'pothole',
            'confidence': 0.91,
            'detectionStatus': 'DETECTED',
            'detectionToken': 'signed-phase1-token',
          }),
          200,
        );
      }
      if (request.url.path == '/api/complaints' && request.method == 'POST') {
        capturedAuth = request.headers['authorization'];
        capturedBodyText = latin1.decode(request.bodyBytes);
        return http.Response(
          jsonEncode({
            'message': 'Complaint submitted successfully.',
            'isDuplicateMerged': false,
            'reportCount': 1,
            'complaint': {
              'id': 'comp-new',
              'description': 'Broken streetlight near park',
              'userCategory': 'streetlight',
              'categoryLabel': 'Streetlight / Electrical Issue',
              'aiPredictedCategory': 'pothole',
              'aiVerificationStatus': 'USER_OVERRIDDEN',
              'isCategoryConfirmed': false,
              'location': {
                'type': 'Point',
                'coordinates': [76.9366, 8.5241],
              },
              'district': 'Thiruvananthapuram',
              'locality': 'Palayam',
              'beforeImageUrl': '/uploads/complaints/new.png',
              'reportCount': 1,
              'severityScore': 25,
              'assignedDepartment': 'KSEB',
              'status': 'Pending',
            },
          }),
          201,
        );
      }
      return http.Response(jsonEncode({'message': 'Not found'}), 404);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final complaintService = ComplaintService(
      authService: authService,
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final locationService = LocationService(
      mockFetcher: () async => const LocationResult(
        latitude: 8.5241,
        longitude: 76.9366,
        locality: 'Palayam',
        district: 'Thiruvananthapuram',
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: ReportIssueScreen(
          complaintService: complaintService,
          locationService: locationService,
          photoPickerOverride: () async => (bytes: _tinyPng, filename: 'light.png'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('Palayam, Thiruvananthapuram'), findsOneWidget);
    expect(find.text('Pothole / Road Damage (PWD)'), findsOneWidget);
    expect(find.text('Streetlight / Electrical Issue (KSEB)'), findsOneWidget);
    expect(find.text('Gallery'), findsNothing);

    // Capturing photo triggers Phase 1 detection and auto-selects pothole
    await tester.tap(find.text('Take Photo'));
    await tester.pumpAndSettle();
    expect(find.text('Retake Photo'), findsOneWidget);
    expect(find.text('Choose Another'), findsNothing);
    expect(find.text('Auto-detected (91%) — tap to change'), findsOneWidget);

    // User manually overrides AI suggestion to KSEB streetlight
    final ksebChip = find.text('Streetlight / Electrical Issue (KSEB)');
    await tester.ensureVisible(ksebChip);
    await tester.tap(ksebChip);
    await tester.pumpAndSettle();
    expect(
      find.text('Changed from AI suggestion (Pothole / Road Damage)'),
      findsOneWidget,
    );

    final descField = find.byType(TextFormField);
    await tester.ensureVisible(descField);
    await tester.enterText(descField, 'Broken streetlight near park');

    final submitBtn = find.text('Submit Report');
    await tester.ensureVisible(submitBtn);
    await tester.tap(submitBtn);
    await tester.pumpAndSettle();

    expect(capturedAuth, 'Bearer saved-jwt');
    expect(capturedBodyText, contains('Broken streetlight near park'));
    expect(capturedBodyText, contains('streetlight'));
    expect(capturedBodyText, contains('signed-phase1-token'));
    expect(capturedBodyText, contains('76.9366'));
    expect(capturedBodyText, contains('8.5241'));
  });

  testWidgets('ReportIssueScreen ignores stale in-flight detection when user manually picks first', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({
      'citysense_citizen_token': 'saved-jwt',
    });

    final detectCompleter = Completer<http.Response>();

    final mockClient = MockClient((request) async {
      if (request.url.path == '/api/categories') {
        return http.Response(
          jsonEncode({
            'categories': [
              {
                'key': 'pothole',
                'label': 'Pothole / Road Damage',
                'department': 'PWD',
              },
              {
                'key': 'garbage',
                'label': 'Garbage / Waste Accumulation',
                'department': 'City Corporation',
              },
            ],
          }),
          200,
        );
      }
      if (request.url.path == '/api/complaints/detect-category') {
        return detectCompleter.future;
      }
      return http.Response(jsonEncode({'message': 'Not found'}), 404);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final complaintService = ComplaintService(
      authService: authService,
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );
    final locationService = LocationService(
      mockFetcher: () async => const LocationResult(
        latitude: 8.5241,
        longitude: 76.9366,
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: ReportIssueScreen(
          complaintService: complaintService,
          locationService: locationService,
          photoPickerOverride: () async => (bytes: _tinyPng, filename: 'trash.png'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Take Photo'));
    await tester.pump();
    expect(find.text('Detecting category...'), findsOneWidget);

    // Citizen picks garbage manually BEFORE slow AI response returns pothole
    final garbageChip = find.text('Garbage / Waste Accumulation (City Corporation)');
    await tester.ensureVisible(garbageChip);
    await tester.tap(garbageChip);
    await tester.pump();

    detectCompleter.complete(
      http.Response(
        jsonEncode({
          'predictedCategory': 'pothole',
          'confidence': 0.85,
          'detectionStatus': 'DETECTED',
          'detectionToken': 'slow-token',
        }),
        200,
      ),
    );
    await tester.pumpAndSettle();

    final choiceChip = tester.widget<ChoiceChip>(
      find.widgetWithText(
        ChoiceChip,
        'Garbage / Waste Accumulation (City Corporation)',
      ),
    );
    expect(choiceChip.selected, isTrue);
    expect(
      find.text('Changed from AI suggestion (Pothole / Road Damage)'),
      findsOneWidget,
    );
  });

  test('ApiConfig does not default to a stale hardcoded LAN IP', () {
    expect(ApiConfig.baseUrl, 'http://127.0.0.1:5000');
  });
}
