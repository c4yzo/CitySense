import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:citysense_citizen/main.dart';
import 'package:citysense_citizen/services/auth_service.dart';

void main() {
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
      return http.Response(jsonEncode({'message': 'Not found'}), 404);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );

    await tester.pumpWidget(CitySenseCitizenApp(authService: authService));
    await tester.pumpAndSettle();

    expect(find.text('CitySense Citizen'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);

    await tester.tap(find.text('New to CitySense? Create an account'));
    await tester.pumpAndSettle();

    expect(find.text('Register as a Citizen'), findsOneWidget);

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Asha Nair');
    await tester.enterText(fields.at(1), 'asha@example.com');
    await tester.enterText(fields.at(2), 'Password123');
    await tester.tap(find.text('Send Verification OTP'));
    await tester.pumpAndSettle();

    expect(find.text('Enter Verification Code'), findsOneWidget);

    await tester.enterText(find.byType(TextFormField), '123456');
    await tester.tap(find.text('Verify & Continue'));
    await tester.pumpAndSettle();

    expect(find.text('Signed in as Asha Nair'), findsOneWidget);
    expect(await authService.getStoredToken(), 'mock-citizen-jwt');
  });

  testWidgets('Restores persisted session via /me and supports logout', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({
      'citysense_citizen_token': 'saved-jwt',
    });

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
      return http.Response(jsonEncode({'message': 'Unauthorized'}), 401);
    });

    final authService = AuthService(
      client: mockClient,
      baseUrl: 'http://localhost:5000',
    );

    await tester.pumpWidget(CitySenseCitizenApp(authService: authService));
    await tester.pumpAndSettle();

    expect(find.text('Signed in as Rahul Menon'), findsOneWidget);

    await tester.tap(find.text('Log Out'));
    await tester.pumpAndSettle();

    expect(find.text('CitySense Citizen'), findsOneWidget);
    expect(await authService.getStoredToken(), isNull);
  });
}
