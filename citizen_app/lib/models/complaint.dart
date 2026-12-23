class AiDetectionResult {
  const AiDetectionResult({
    required this.predictedCategory,
    required this.confidence,
    required this.detectionStatus,
    this.detectionToken,
  });

  final String? predictedCategory;
  final double confidence;
  final String detectionStatus;
  final String? detectionToken;

  factory AiDetectionResult.fromJson(Map<String, dynamic> json) {
    return AiDetectionResult(
      predictedCategory: json['predictedCategory']?.toString(),
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.0,
      detectionStatus: (json['detectionStatus'] ?? 'AI_UNAVAILABLE').toString(),
      detectionToken: json['detectionToken']?.toString(),
    );
  }
}

class ComplaintCategory {
  const ComplaintCategory({
    required this.key,
    required this.label,
    required this.department,
  });

  final String key;
  final String label;
  final String department;

  factory ComplaintCategory.fromJson(Map<String, dynamic> json) {
    return ComplaintCategory(
      key: (json['key'] ?? '').toString(),
      label: (json['label'] ?? json['key'] ?? '').toString(),
      department: (json['department'] ?? '').toString(),
    );
  }
}

class ComplaintItem {
  const ComplaintItem({
    required this.id,
    required this.description,
    required this.userCategory,
    required this.categoryLabel,
    required this.aiVerificationStatus,
    required this.isCategoryConfirmed,
    required this.longitude,
    required this.latitude,
    required this.beforeImageUrl,
    required this.reportCount,
    required this.severityScore,
    required this.assignedDepartment,
    required this.status,
    required this.createdAt,
    this.aiPredictedCategory,
    this.aiConfidence,
    this.isUrbanArea = false,
    this.district,
    this.locality,
    this.afterImageUrl,
    this.assignedFieldWorker,
    this.resolvedAt,
  });

  final String id;
  final String description;
  final String userCategory;
  final String categoryLabel;
  final String? aiPredictedCategory;
  final double? aiConfidence;
  final String aiVerificationStatus;
  final bool isCategoryConfirmed;
  final bool isUrbanArea;
  final double longitude;
  final double latitude;
  final String? district;
  final String? locality;
  final String? beforeImageUrl;
  final String? afterImageUrl;
  final int reportCount;
  final num severityScore;
  final String assignedDepartment;
  final String? assignedFieldWorker;
  final String status;
  final DateTime? createdAt;
  final DateTime? resolvedAt;

  String get locationSummary {
    final parts = <String>[
      if (locality != null && locality!.trim().isNotEmpty) locality!.trim(),
      if (district != null &&
          district!.trim().isNotEmpty &&
          district!.trim() != locality?.trim())
        district!.trim(),
    ];
    if (parts.isNotEmpty) {
      return parts.join(', ');
    }
    return '${latitude.toStringAsFixed(5)}, ${longitude.toStringAsFixed(5)}';
  }

  factory ComplaintItem.fromJson(Map<String, dynamic> json) {
    final location = json['location'];
    double lng = 0;
    double lat = 0;
    if (location is Map<String, dynamic>) {
      final coords = location['coordinates'];
      if (coords is List && coords.length >= 2) {
        lng = (coords[0] as num?)?.toDouble() ?? 0;
        lat = (coords[1] as num?)?.toDouble() ?? 0;
      }
    }

    return ComplaintItem(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      userCategory: (json['userCategory'] ?? '').toString(),
      categoryLabel: (json['categoryLabel'] ?? json['userCategory'] ?? '').toString(),
      aiPredictedCategory: json['aiPredictedCategory']?.toString(),
      aiConfidence: (json['aiConfidence'] as num?)?.toDouble(),
      aiVerificationStatus: (json['aiVerificationStatus'] ?? 'Unverified').toString(),
      isCategoryConfirmed: json['isCategoryConfirmed'] == true,
      isUrbanArea: json['isUrbanArea'] == true,
      longitude: lng,
      latitude: lat,
      district: json['district']?.toString(),
      locality: json['locality']?.toString(),
      beforeImageUrl: json['beforeImageUrl']?.toString(),
      afterImageUrl: json['afterImageUrl']?.toString(),
      reportCount: (json['reportCount'] as num?)?.toInt() ?? 1,
      severityScore: (json['severityScore'] as num?) ?? 1,
      assignedDepartment: (json['assignedDepartment'] ?? '').toString(),
      assignedFieldWorker: json['assignedFieldWorker']?.toString(),
      status: (json['status'] ?? 'Pending').toString(),
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString())
          : null,
      resolvedAt: json['resolvedAt'] != null
          ? DateTime.tryParse(json['resolvedAt'].toString())
          : null,
    );
  }
}
