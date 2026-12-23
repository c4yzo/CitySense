import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

import '../models/complaint.dart';
import '../services/complaint_service.dart';
import '../services/location_service.dart';

typedef PhotoPickerCallback = Future<({Uint8List bytes, String filename})?> Function();

class ReportIssueScreen extends StatefulWidget {
  const ReportIssueScreen({
    super.key,
    required this.complaintService,
    required this.locationService,
    this.photoPickerOverride,
  });

  final ComplaintService complaintService;
  final LocationService locationService;
  final PhotoPickerCallback? photoPickerOverride;

  @override
  State<ReportIssueScreen> createState() => _ReportIssueScreenState();
}

class _ReportIssueScreenState extends State<ReportIssueScreen> {
  final _formKey = GlobalKey<FormState>();
  final _descriptionController = TextEditingController();
  final _imagePicker = ImagePicker();

  Uint8List? _photoBytes;
  String? _photoFilename;

  bool _isLoadingLocation = true;
  LocationResult? _location;
  String? _locationError;

  bool _isLoadingCategories = true;
  List<ComplaintCategory> _categories = const [];
  String? _categoriesError;
  String? _selectedCategoryKey;

  int _detectionRequestId = 0;
  bool _isDetectingCategory = false;
  bool _userManuallySelected = false;
  AiDetectionResult? _aiDetection;

  bool _isSubmitting = false;
  String? _submitError;

  @override
  void initState() {
    super.initState();
    _loadLocation();
    _loadCategories();
  }

  @override
  void dispose() {
    _detectionRequestId++;
    _descriptionController.dispose();
    super.dispose();
  }

  Future<void> _loadLocation() async {
    setState(() {
      _isLoadingLocation = true;
      _locationError = null;
    });

    try {
      final result = await widget.locationService.fetchCurrentLocation();
      if (!mounted) return;
      setState(() {
        _location = result;
      });
    } on LocationException catch (err) {
      if (!mounted) return;
      setState(() {
        _locationError = err.message;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _locationError = 'Unable to determine GPS location.';
      });
    } finally {
      if (mounted) {
        setState(() {
          _isLoadingLocation = false;
        });
      }
    }
  }

  Future<void> _loadCategories() async {
    setState(() {
      _isLoadingCategories = true;
      _categoriesError = null;
    });

    try {
      final list = await widget.complaintService.fetchCategories();
      if (!mounted) return;
      setState(() {
        _categories = list;
        final predicted = _aiDetection?.predictedCategory;
        if (!_userManuallySelected &&
            _selectedCategoryKey == null &&
            predicted != null &&
            list.any((item) => item.key == predicted)) {
          _selectedCategoryKey = predicted;
        }
      });
    } on ComplaintException catch (err) {
      if (!mounted) return;
      setState(() {
        _categoriesError = err.message;
      });
    } finally {
      if (mounted) {
        setState(() {
          _isLoadingCategories = false;
        });
      }
    }
  }

  Future<void> _capturePhoto() async {
    try {
      late final Uint8List bytes;
      late final String filename;

      if (widget.photoPickerOverride != null) {
        final picked = await widget.photoPickerOverride!();
        if (picked == null || !mounted) return;
        bytes = picked.bytes;
        filename = picked.filename;
      } else {
        final file = await _imagePicker.pickImage(
          source: ImageSource.camera,
          maxWidth: 1600,
          imageQuality: 85,
        );
        if (file == null) return;
        bytes = await file.readAsBytes();
        if (!mounted) return;
        filename = file.name.isNotEmpty ? file.name : 'issue.jpg';
      }

      final requestId = ++_detectionRequestId;
      setState(() {
        _photoBytes = bytes;
        _photoFilename = filename;
        _submitError = null;
        _userManuallySelected = false;
        _selectedCategoryKey = null;
        _aiDetection = null;
        _isDetectingCategory = true;
      });

      unawaited(_runCategoryDetection(requestId, bytes, filename));
    } on PlatformException catch (err) {
      if (!mounted) return;
      setState(() {
        _submitError = err.message ?? 'Could not access camera.';
      });
    }
  }

  Future<void> _runCategoryDetection(
    int requestId,
    Uint8List bytes,
    String filename,
  ) async {
    final result = await widget.complaintService.detectCategory(
      imageBytes: bytes,
      filename: filename,
    );

    if (!mounted || requestId != _detectionRequestId) {
      return;
    }

    setState(() {
      _isDetectingCategory = false;
      _aiDetection = result;

      final predicted = result.predictedCategory;
      if (!_userManuallySelected &&
          predicted != null &&
          _categories.any((c) => c.key == predicted)) {
        _selectedCategoryKey = predicted;
      }
    });
  }

  String _categoryLabelFor(String key) {
    for (final cat in _categories) {
      if (cat.key == key) return cat.label;
    }
    return key;
  }

  Widget _buildCategoryStatusStrip(ThemeData theme) {
    if (_isDetectingCategory) {
      return Row(
        children: [
          const SizedBox(
            width: 14,
            height: 14,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
          const SizedBox(width: 8),
          Text(
            'Detecting category...',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.primary,
            ),
          ),
        ],
      );
    }

    final detection = _aiDetection;
    if (detection != null && detection.predictedCategory != null) {
      final predicted = detection.predictedCategory!;
      final pct = (detection.confidence * 100).round();
      final isChanged =
          _selectedCategoryKey != null && _selectedCategoryKey != predicted;
      final text = isChanged
          ? 'Changed from AI suggestion (${_categoryLabelFor(predicted)})'
          : 'Auto-detected ($pct%) — tap to change';
      return Row(
        children: [
          Icon(
            isChanged ? Icons.edit_outlined : Icons.auto_awesome_outlined,
            size: 15,
            color: isChanged
                ? theme.colorScheme.tertiary
                : theme.colorScheme.primary,
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              text,
              style: theme.textTheme.bodySmall?.copyWith(
                color: isChanged
                    ? theme.colorScheme.tertiary
                    : theme.colorScheme.primary,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      );
    }

    if (detection != null) {
      final text = switch (detection.detectionStatus) {
        'SERVER_UNREACHABLE' =>
          'Cannot reach CitySense server — check connection',
        'AI_UNAVAILABLE' => 'AI helper offline — select category manually',
        _ => 'No clear match — select category manually',
      };
      return Text(
        text,
        style: theme.textTheme.bodySmall?.copyWith(
          color: detection.detectionStatus == 'SERVER_UNREACHABLE'
              ? theme.colorScheme.error
              : theme.colorScheme.onSurfaceVariant,
        ),
      );
    }

    return Text(
      'Take a photo to auto-detect, or select category manually',
      style: theme.textTheme.bodySmall?.copyWith(
        color: theme.colorScheme.onSurfaceVariant,
      ),
    );
  }

  Future<void> _submit() async {
    setState(() => _submitError = null);

    if (_photoBytes == null || _photoFilename == null) {
      setState(() => _submitError = 'Please attach a photo of the issue.');
      return;
    }
    if (_location == null) {
      setState(() => _submitError = 'GPS coordinates are required before submitting.');
      return;
    }
    if (_selectedCategoryKey == null) {
      setState(() => _submitError = 'Please select an issue category.');
      return;
    }
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isSubmitting = true);

    try {
      final result = await widget.complaintService.submitComplaint(
        imageBytes: _photoBytes!,
        filename: _photoFilename!,
        description: _descriptionController.text,
        category: _selectedCategoryKey!,
        longitude: _location!.longitude,
        latitude: _location!.latitude,
        district: _location!.district,
        locality: _location!.locality,
        aiDetectionToken: _aiDetection?.detectionToken,
      );
      if (!mounted) return;
      final feedback = result.isDuplicateMerged
          ? 'Added to an existing nearby issue (${result.reportCount} total reports).'
          : 'Issue submitted and routed to ${result.complaint.assignedDepartment}.';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(feedback)),
      );
      Navigator.of(context).pop(result.complaint);
    } on ComplaintException catch (err) {
      if (!mounted) return;
      setState(() => _submitError = err.message);
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(title: const Text('Report Issue')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 540),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // 1. Photo Picker (drives instant AI category detection)
                    Text(
                      '1. Issue Photo',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 8),
                    if (_photoBytes != null) ...[
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.memory(
                          _photoBytes!,
                          height: 200,
                          width: double.infinity,
                          fit: BoxFit.cover,
                        ),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: _isSubmitting ? null : _capturePhoto,
                        icon: const Icon(Icons.camera_alt_outlined),
                        label: const Text('Retake Photo'),
                      ),
                    ] else
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: theme.colorScheme.outlineVariant,
                          ),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: OutlinedButton.icon(
                          onPressed: _isSubmitting ? null : _capturePhoto,
                          icon: const Icon(Icons.camera_alt_outlined),
                          label: const Text('Take Photo'),
                        ),
                      ),
                    const SizedBox(height: 20),

                    // 2. Dynamic Category Selector + AI Status Strip
                    Text(
                      '2. Issue Category',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 6),
                    _buildCategoryStatusStrip(theme),
                    const SizedBox(height: 8),
                    if (_isLoadingCategories)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 8),
                        child: LinearProgressIndicator(),
                      )
                    else if (_categoriesError != null)
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              _categoriesError!,
                              style: TextStyle(color: theme.colorScheme.error),
                            ),
                          ),
                          TextButton(
                            onPressed: _loadCategories,
                            child: const Text('Retry'),
                          ),
                        ],
                      )
                    else
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: _categories.map((category) {
                          final isSelected = category.key == _selectedCategoryKey;
                          return ChoiceChip(
                            label: Text('${category.label} (${category.department})'),
                            selected: isSelected,
                            onSelected: _isSubmitting
                                ? null
                                : (selected) {
                                    if (selected) {
                                      setState(() {
                                        _selectedCategoryKey = category.key;
                                        _userManuallySelected = true;
                                      });
                                    }
                                  },
                          );
                        }).toList(),
                      ),
                    const SizedBox(height: 20),

                    // 3. Location Strip
                    Text(
                      '3. GPS Location',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: _locationError != null
                              ? theme.colorScheme.error
                              : theme.colorScheme.outlineVariant,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            _locationError != null
                                ? Icons.location_off_outlined
                                : Icons.my_location,
                            color: _locationError != null
                                ? theme.colorScheme.error
                                : theme.colorScheme.primary,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: _isLoadingLocation
                                ? const Text('Fetching GPS coordinates...')
                                : Text(
                                    _location != null
                                        ? _location!.displayLabel
                                        : (_locationError ?? 'Location unavailable'),
                                    style: TextStyle(
                                      color: _locationError != null
                                          ? theme.colorScheme.error
                                          : null,
                                    ),
                                  ),
                          ),
                          IconButton(
                            tooltip: 'Refresh GPS',
                            onPressed: _isLoadingLocation || _isSubmitting
                                ? null
                                : _loadLocation,
                            icon: _isLoadingLocation
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.refresh),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),

                    // 4. Short Description
                    Text(
                      '4. Description',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextFormField(
                      controller: _descriptionController,
                      maxLines: 3,
                      maxLength: 500,
                      enabled: !_isSubmitting,
                      decoration: const InputDecoration(
                        hintText: 'Briefly describe the issue and nearby landmark...',
                        border: OutlineInputBorder(),
                      ),
                      validator: (value) {
                        if ((value?.trim().length ?? 0) < 3) {
                          return 'Please enter at least 3 characters.';
                        }
                        return null;
                      },
                    ),
                    if (_submitError != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.errorContainer,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          _submitError!,
                          style: TextStyle(
                            color: theme.colorScheme.onErrorContainer,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _isSubmitting ? null : _submit,
                      style: FilledButton.styleFrom(
                        minimumSize: const Size.fromHeight(48),
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Text('Submit Report'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
