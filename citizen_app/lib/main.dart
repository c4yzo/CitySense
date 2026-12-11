import 'package:flutter/material.dart';
import 'screens/auth_gate_screen.dart';
import 'services/auth_service.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final authService = AuthService();
  runApp(CitySenseCitizenApp(authService: authService));
}

class CitySenseCitizenApp extends StatelessWidget {
  const CitySenseCitizenApp({super.key, required this.authService});

  final AuthService authService;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'CitySense',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0F766E)),
        useMaterial3: true,
      ),
      home: AuthGateScreen(authService: authService),
    );
  }
}
