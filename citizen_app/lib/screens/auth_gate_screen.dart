import 'package:flutter/material.dart';
import '../services/auth_service.dart';
import '../services/complaint_service.dart';
import '../services/location_service.dart';
import 'home_screen.dart';
import 'login_screen.dart';

class AuthGateScreen extends StatefulWidget {
  const AuthGateScreen({
    super.key,
    required this.authService,
    required this.complaintService,
    required this.locationService,
  });

  final AuthService authService;
  final ComplaintService complaintService;
  final LocationService locationService;

  @override
  State<AuthGateScreen> createState() => _AuthGateScreenState();
}

class _AuthGateScreenState extends State<AuthGateScreen> {
  @override
  void initState() {
    super.initState();
    _checkSession();
  }

  Future<void> _checkSession() async {
    final user = await widget.authService.restoreSession();
    if (!mounted) return;

    final nextRoute = user != null
        ? HomeScreen(
            authService: widget.authService,
            complaintService: widget.complaintService,
            locationService: widget.locationService,
            user: user,
          )
        : LoginScreen(
            authService: widget.authService,
            complaintService: widget.complaintService,
            locationService: widget.locationService,
          );

    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => nextRoute),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.location_city_rounded,
              size: 56,
              color: Theme.of(context).colorScheme.primary,
            ),
            const SizedBox(height: 16),
            Text(
              'CitySense',
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
            ),
            const SizedBox(height: 24),
            const SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(strokeWidth: 2.5),
            ),
          ],
        ),
      ),
    );
  }
}
