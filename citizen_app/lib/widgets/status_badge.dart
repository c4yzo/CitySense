import 'package:flutter/material.dart';

class StatusBadge extends StatelessWidget {
  const StatusBadge({super.key, required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final (Color bg, Color fg) = switch (status) {
      'Resolved' => (const Color(0xFFDCFCE7), const Color(0xFF166534)),
      'Verification Pending' => (const Color(0xFFFEF3C7), const Color(0xFF92400E)),
      'Assigned' => (const Color(0xFFDBEAFE), const Color(0xFF1E40AF)),
      _ => (colorScheme.surfaceContainerHighest, colorScheme.onSurfaceVariant),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: fg,
              fontWeight: FontWeight.w600,
            ),
      ),
    );
  }
}

class AiVerificationBadge extends StatelessWidget {
  const AiVerificationBadge({super.key, required this.aiVerificationStatus});

  final String aiVerificationStatus;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final (String label, IconData icon, Color bg, Color fg) =
        switch (aiVerificationStatus) {
      'AI_ACCEPTED' || 'Matched' || 'Verified' => (
          'AI Verified',
          Icons.verified_outlined,
          const Color(0xFFCCFBF1),
          const Color(0xFF0F766E),
        ),
      'USER_OVERRIDDEN' || 'Mismatch' => (
          'User Overridden',
          Icons.edit_note_outlined,
          const Color(0xFFFEF3C7),
          const Color(0xFF92400E),
        ),
      'MANUAL_AI_UNAVAILABLE' => (
          'AI Unavailable',
          Icons.cloud_off_outlined,
          colorScheme.surfaceContainerHigh,
          colorScheme.onSurfaceVariant,
        ),
      'MANUAL_NO_DETECTION' => (
          'Manual Category',
          Icons.touch_app_outlined,
          colorScheme.surfaceContainerHigh,
          colorScheme.onSurfaceVariant,
        ),
      _ => (
          'Pending Review',
          Icons.hourglass_empty_rounded,
          colorScheme.surfaceContainerHigh,
          colorScheme.onSurfaceVariant,
        ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 12, color: fg),
          const SizedBox(width: 4),
          Text(
            label,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: fg,
                  fontWeight: FontWeight.w600,
                ),
          ),
        ],
      ),
    );
  }
}

String formatReportDate(DateTime? dt) {
  if (dt == null) return 'Just now';
  final local = dt.toLocal();
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  final hour = local.hour.toString().padLeft(2, '0');
  final minute = local.minute.toString().padLeft(2, '0');
  return '${local.day} ${months[local.month - 1]} ${local.year}, $hour:$minute';
}
