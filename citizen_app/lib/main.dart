import 'package:flutter/material.dart';
import 'screens/auth_gate_screen.dart';
import 'services/auth_service.dart';
import 'services/complaint_service.dart';
import 'services/location_service.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final authService = AuthService();
  final complaintService = ComplaintService(authService: authService);
  final locationService = LocationService();
  runApp(
    CitySenseCitizenApp(
      authService: authService,
      complaintService: complaintService,
      locationService: locationService,
    ),
  );
}

class CitySenseCitizenApp extends StatelessWidget {
  const CitySenseCitizenApp({
    super.key,
    required this.authService,
    this.complaintService,
    this.locationService,
  });

  final AuthService authService;
  final ComplaintService? complaintService;
  final LocationService? locationService;

  @override
  Widget build(BuildContext context) {
    final resolvedComplaintService =
        complaintService ?? ComplaintService(authService: authService);
    final resolvedLocationService = locationService ?? LocationService();

    return MaterialApp(
      title: 'CitySense',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0F766E)),
        useMaterial3: true,
      ),
      home: AuthGateScreen(
        authService: authService,
        complaintService: resolvedComplaintService,
        locationService: resolvedLocationService,
      ),
    );
  }
}
