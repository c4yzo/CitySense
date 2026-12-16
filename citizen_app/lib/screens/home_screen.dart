import 'package:flutter/material.dart';

import '../models/complaint.dart';
import '../services/auth_service.dart';
import '../services/complaint_service.dart';
import '../services/location_service.dart';
import 'login_screen.dart';
import 'my_reports_screen.dart';
import 'report_issue_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.authService,
    required this.complaintService,
    required this.locationService,
    required this.user,
  });

  final AuthService authService;
  final ComplaintService complaintService;
  final LocationService locationService;
  final CitizenUser user;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _selectedIndex = 0;
  final ValueNotifier<int> _reportsRefreshNotifier = ValueNotifier<int>(0);

  @override
  void dispose() {
    _reportsRefreshNotifier.dispose();
    super.dispose();
  }

  Future<void> _logout() async {
    await widget.authService.logout();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(
        builder: (_) => LoginScreen(
          authService: widget.authService,
          complaintService: widget.complaintService,
          locationService: widget.locationService,
        ),
      ),
      (route) => false,
    );
  }

  Future<void> _openReportIssue() async {
    final created = await Navigator.of(context).push<ComplaintItem>(
      MaterialPageRoute(
        builder: (_) => ReportIssueScreen(
          complaintService: widget.complaintService,
          locationService: widget.locationService,
        ),
      ),
    );

    if (created != null && mounted) {
      setState(() {
        _selectedIndex = 1;
      });
      _reportsRefreshNotifier.value++;
    }
  }

  @override
  Widget build(BuildContext context) {
    final pages = [
      _PublicMapPlaceholderTab(user: widget.user),
      MyReportsScreen(
        complaintService: widget.complaintService,
        refreshNotifier: _reportsRefreshNotifier,
      ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(_selectedIndex == 0 ? 'CitySense' : 'My Reports'),
        actions: [
          IconButton(
            tooltip: 'Log out',
            onPressed: _logout,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: IndexedStack(
        index: _selectedIndex,
        children: pages,
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openReportIssue,
        icon: const Icon(Icons.add_a_photo_outlined),
        label: const Text('Report Issue'),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (index) {
          setState(() => _selectedIndex = index);
          if (index == 1) {
            _reportsRefreshNotifier.value++;
          }
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.map_outlined),
            selectedIcon: Icon(Icons.map),
            label: 'Map',
          ),
          NavigationDestination(
            icon: Icon(Icons.assignment_outlined),
            selectedIcon: Icon(Icons.assignment),
            label: 'My Reports',
          ),
        ],
      ),
    );
  }
}

class _PublicMapPlaceholderTab extends StatelessWidget {
  const _PublicMapPlaceholderTab({required this.user});

  final CitizenUser user;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.map_outlined,
                size: 56,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(height: 16),
              Text(
                'Welcome, ${user.name}',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 8),
              Text(
                'Public Complaint Map arrives in Step 4. Use Report Issue below to submit a civic issue or check My Reports.',
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
