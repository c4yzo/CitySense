import 'package:flutter/material.dart';

import '../models/complaint.dart';
import '../services/complaint_service.dart';
import '../widgets/status_badge.dart';

class ComplaintDetailScreen extends StatefulWidget {
  const ComplaintDetailScreen({
    super.key,
    required this.complaintService,
    required this.initialComplaint,
  });

  final ComplaintService complaintService;
  final ComplaintItem initialComplaint;

  @override
  State<ComplaintDetailScreen> createState() => _ComplaintDetailScreenState();
}

class _ComplaintDetailScreenState extends State<ComplaintDetailScreen> {
  late ComplaintItem _complaint = widget.initialComplaint;

  @override
  void initState() {
    super.initState();
    _refreshDetail();
  }

  Future<void> _refreshDetail() async {
    try {
      final latest = await widget.complaintService.fetchComplaintDetail(
        widget.initialComplaint.id,
      );
      if (!mounted) return;
      setState(() => _complaint = latest);
    } catch (_) {
      // Keep initial snapshot if offline.
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final beforeUrl = widget.complaintService.resolveMediaUrl(
      _complaint.beforeImageUrl,
    );
    final afterUrl = widget.complaintService.resolveMediaUrl(
      _complaint.afterImageUrl,
    );

    const stages = ['Pending', 'Assigned', 'Verification Pending', 'Resolved'];
    final currentStageIndex = stages.indexOf(_complaint.status);

    return Scaffold(
      appBar: AppBar(title: const Text('Complaint Detail')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          _complaint.categoryLabel,
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      StatusBadge(status: _complaint.status),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 12,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      AiVerificationBadge(
                        aiVerificationStatus: _complaint.aiVerificationStatus,
                      ),
                      _MetaChip(
                        icon: Icons.apartment_outlined,
                        label: _complaint.assignedDepartment,
                      ),
                      _MetaChip(
                        icon: Icons.people_outline,
                        label:
                            '${_complaint.reportCount} ${_complaint.reportCount == 1 ? 'report' : 'reports'}',
                      ),
                      _MetaChip(
                        icon: Icons.schedule,
                        label: formatReportDate(_complaint.createdAt),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),

                  // Before Photo
                  Text(
                    'Reported Photo (Before)',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: beforeUrl != null
                        ? Image.network(
                            beforeUrl,
                            height: 240,
                            width: double.infinity,
                            fit: BoxFit.cover,
                            errorBuilder: (_, _, _) => const _PhotoPlaceholder(
                              label: 'Unable to load reported photo',
                            ),
                          )
                        : const _PhotoPlaceholder(label: 'No photo attached'),
                  ),
                  const SizedBox(height: 20),

                  // Description & Location
                  Text(
                    'Description',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(_complaint.description, style: theme.textTheme.bodyLarge),
                  const SizedBox(height: 16),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.location_on_outlined,
                        size: 20,
                        color: theme.colorScheme.primary,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _complaint.locationSummary,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                            Text(
                              'GPS: ${_complaint.latitude.toStringAsFixed(5)}, ${_complaint.longitude.toStringAsFixed(5)}',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 24),

                  // Status Timeline
                  Text(
                    'Resolution Timeline',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 12),
                  ...List.generate(stages.length, (index) {
                    final stage = stages[index];
                    final isDone =
                        currentStageIndex >= 0 && index <= currentStageIndex;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Row(
                        children: [
                          Icon(
                            isDone
                                ? Icons.check_circle
                                : Icons.radio_button_unchecked,
                            size: 20,
                            color: isDone
                                ? theme.colorScheme.primary
                                : theme.colorScheme.outlineVariant,
                          ),
                          const SizedBox(width: 10),
                          Text(
                            stage,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              fontWeight:
                                  isDone ? FontWeight.w600 : FontWeight.w400,
                              color: isDone
                                  ? theme.colorScheme.onSurface
                                  : theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                  const SizedBox(height: 20),

                  // Reserved Before / After Resolution Section
                  Text(
                    'After-Resolution Proof',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (afterUrl != null)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.network(
                        afterUrl,
                        height: 220,
                        width: double.infinity,
                        fit: BoxFit.cover,
                      ),
                    )
                  else
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: theme.colorScheme.outlineVariant,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.compare_outlined,
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              'The side-by-side "After" verification photo will appear here once ${_complaint.assignedDepartment} completes and verifies the fix.',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MetaChip extends StatelessWidget {
  const _MetaChip({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          icon,
          size: 16,
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
        const SizedBox(width: 4),
        Text(
          label,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
        ),
      ],
    );
  }
}

class _PhotoPlaceholder extends StatelessWidget {
  const _PhotoPlaceholder({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 180,
      color: Theme.of(context).colorScheme.surfaceContainerHighest,
      child: Center(child: Text(label)),
    );
  }
}
