const fs = require('fs');
const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const {
  CATEGORY_CONFIG,
  normalizeCategory,
  isValidCategory,
  getDepartmentForCategory,
} = require('../config/categories');
const { DUPLICATE_RADIUS_METERS, evaluateUrbanZone } = require('../config/scoring');
const { calculateSeverityScore } = require('../utils/severityCalculator');
const {
  detectCategoryFromImage,
  resolveOverrideVerification,
} = require('./aiClientService');
const {
  hashImageBytes,
  signAiDetectionToken,
  verifyAiDetectionToken,
} = require('../utils/tokens');
const { removeUploadedMedia } = require('../middleware/upload');

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseCoordinate(value, min, max, label) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw createHttpError(400, `Valid ${label} (${min} to ${max}) is required.`);
  }
  return num;
}

function serializeComplaint(doc) {
  const categoryInfo = CATEGORY_CONFIG[doc.userCategory];
  return {
    id: doc._id,
    citizenId: doc.citizenId,
    description: doc.description,
    userCategory: doc.userCategory,
    categoryLabel: categoryInfo ? categoryInfo.label : doc.userCategory,
    aiPredictedCategory: doc.aiPredictedCategory,
    aiConfidence: doc.aiConfidence ?? null,
    aiVerificationStatus: doc.aiVerificationStatus,
    isCategoryConfirmed: doc.isCategoryConfirmed,
    location: doc.location,
    district: doc.district,
    locality: doc.locality,
    isUrbanArea: Boolean(doc.isUrbanArea),
    urbanZoneName: doc.urbanZoneName ?? null,
    beforeImageUrl: doc.beforeImageUrl,
    afterImageUrl: doc.afterImageUrl,
    reportCount: doc.reportCount,
    reporters: (doc.reporters || []).map((entry) => ({
      citizenId: entry.citizenId,
      note: entry.note,
      imageUrl: entry.imageUrl ?? null,
      reportedAt: entry.reportedAt,
    })),
    severityScore: doc.severityScore,
    assignedDepartment: doc.assignedDepartment,
    assignedFieldWorker: doc.assignedFieldWorker,
    status: doc.status,
    resolvedAt: doc.resolvedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Phase 1 stateless detection: run AI prediction on in-memory photo bytes and sign
 * a short-lived detectionToken bound to the citizen and image SHA-256 hash.
 */
async function detectCategoryForCitizen({
  citizenId,
  buffer,
  filename,
  mimeType,
  aiDetector = detectCategoryFromImage,
}) {
  if (!buffer || !buffer.length) {
    throw createHttpError(400, 'An issue photo is required for category detection.');
  }

  const detection = await aiDetector({
    buffer,
    filename,
    mimeType,
  });

  const imageHash = hashImageBytes(buffer);
  const detectionToken = signAiDetectionToken({
    citizenId,
    predictedCategory: detection.predictedCategory,
    confidence: detection.confidence,
    detectionStatus: detection.detectionStatus,
    imageHash,
  });

  return {
    predictedCategory: detection.predictedCategory,
    confidence: detection.confidence,
    detectionStatus: detection.detectionStatus,
    detectionToken,
  };
}

/**
 * Phase 2 submission pipeline:
 * 1. Reuse verified Phase 1 detectionToken when image hash matches (avoiding double YOLO inference),
 *    or fall back to live AI detection if missing/invalid/swapped.
 * 2. Resolve override-aware aiVerificationStatus against finalCategory.
 * 3. Merge nearby open duplicates under finalCategory, compute urban boost + severityScore, persist.
 */
async function createComplaint({
  citizenId,
  description,
  category,
  longitude,
  latitude,
  district,
  locality,
  beforeImageUrl,
  uploadedFilePath,
  uploadedFilename,
  uploadedMimeType,
  aiDetectionToken,
  aiDetector = detectCategoryFromImage,
  duplicateRadiusMeters = DUPLICATE_RADIUS_METERS,
}) {
  if (!beforeImageUrl) {
    throw createHttpError(400, 'An issue photo is required.');
  }

  const trimmedDescription = typeof description === 'string' ? description.trim() : '';
  if (trimmedDescription.length < 3) {
    throw createHttpError(400, 'Description must be at least 3 characters.');
  }

  const normalizedCategory = normalizeCategory(category);
  if (!isValidCategory(normalizedCategory)) {
    throw createHttpError(400, 'Selected complaint category is invalid.');
  }

  const assignedDepartment = getDepartmentForCategory(normalizedCategory);
  const lng = parseCoordinate(longitude, -180, 180, 'longitude');
  const lat = parseCoordinate(latitude, -90, 90, 'latitude');

  const cleanDistrict =
    typeof district === 'string' && district.trim() ? district.trim() : null;
  const cleanLocality =
    typeof locality === 'string' && locality.trim() ? locality.trim() : null;

  // Stage 1: Verify Phase 1 detection token against uploaded image bytes, or run fallback AI call
  let detection = null;
  if (aiDetectionToken && uploadedFilePath) {
    try {
      const fileBytes = await fs.promises.readFile(uploadedFilePath);
      detection = verifyAiDetectionToken(aiDetectionToken, {
        citizenId,
        imageHash: hashImageBytes(fileBytes),
      });
    } catch {
      detection = null;
    }
  }

  if (!detection) {
    detection = await aiDetector({
      filePath: uploadedFilePath,
      filename: uploadedFilename,
      mimeType: uploadedMimeType,
    });
  }

  const aiResult = resolveOverrideVerification({
    detection,
    finalCategory: normalizedCategory,
  });

  // Stage 2: Geospatial proximity query for open duplicates under citizen's final confirmed category
  const nearbyOpenComplaint = await Complaint.findOne({
    userCategory: normalizedCategory,
    status: { $ne: 'Resolved' },
    location: {
      $nearSphere: {
        $geometry: {
          type: 'Point',
          coordinates: [lng, lat],
        },
        $maxDistance: duplicateRadiusMeters,
      },
    },
  });

  const urbanResult = evaluateUrbanZone(lng, lat);

  if (nearbyOpenComplaint) {
    const alreadyReported =
      String(nearbyOpenComplaint.citizenId) === String(citizenId) ||
      (nearbyOpenComplaint.reporters || []).some(
        (entry) => String(entry.citizenId) === String(citizenId)
      );

    if (alreadyReported) {
      await removeUploadedMedia(beforeImageUrl);
    } else {
      nearbyOpenComplaint.reporters.push({
        citizenId,
        note: trimmedDescription,
        imageUrl: beforeImageUrl,
        reportedAt: new Date(),
      });
      nearbyOpenComplaint.reportCount += 1;

      if (
        nearbyOpenComplaint.aiVerificationStatus !== 'AI_ACCEPTED' &&
        aiResult.aiVerificationStatus === 'AI_ACCEPTED'
      ) {
        nearbyOpenComplaint.aiPredictedCategory = aiResult.aiPredictedCategory;
        nearbyOpenComplaint.aiConfidence = aiResult.aiConfidence;
        nearbyOpenComplaint.aiVerificationStatus = aiResult.aiVerificationStatus;
        nearbyOpenComplaint.isCategoryConfirmed = true;
      }
    }

    if (!nearbyOpenComplaint.isUrbanArea && urbanResult.isUrbanArea) {
      nearbyOpenComplaint.isUrbanArea = true;
      nearbyOpenComplaint.urbanZoneName = urbanResult.urbanZoneName;
    }

    nearbyOpenComplaint.severityScore = calculateSeverityScore({
      reportCount: nearbyOpenComplaint.reportCount,
      isUrbanArea: nearbyOpenComplaint.isUrbanArea,
      aiVerificationStatus: nearbyOpenComplaint.aiVerificationStatus,
    });

    await nearbyOpenComplaint.save();

    return {
      complaint: serializeComplaint(nearbyOpenComplaint),
      isDuplicateMerged: true,
    };
  }

  // Stage 3: Urban boost + severity score for a fresh complaint
  const severityScore = calculateSeverityScore({
    reportCount: 1,
    isUrbanArea: urbanResult.isUrbanArea,
    aiVerificationStatus: aiResult.aiVerificationStatus,
  });

  const complaint = await Complaint.create({
    citizenId,
    reporters: [
      {
        citizenId,
        note: trimmedDescription,
        imageUrl: beforeImageUrl,
        reportedAt: new Date(),
      },
    ],
    description: trimmedDescription,
    userCategory: normalizedCategory,
    aiPredictedCategory: aiResult.aiPredictedCategory,
    aiConfidence: aiResult.aiConfidence,
    aiVerificationStatus: aiResult.aiVerificationStatus,
    isCategoryConfirmed: aiResult.isCategoryConfirmed,
    location: {
      type: 'Point',
      coordinates: [lng, lat],
    },
    district: cleanDistrict,
    locality: cleanLocality,
    isUrbanArea: urbanResult.isUrbanArea,
    urbanZoneName: urbanResult.urbanZoneName,
    beforeImageUrl,
    reportCount: 1,
    severityScore,
    assignedDepartment,
    status: 'Pending',
  });

  return {
    complaint: serializeComplaint(complaint),
    isDuplicateMerged: false,
  };
}

/**
 * Retrieve all complaints where the citizen appears in reporters, sorted newest first.
 */
async function getComplaintsForCitizen(citizenId) {
  const complaints = await Complaint.find({ 'reporters.citizenId': citizenId }).sort({
    createdAt: -1,
  });
  return complaints.map(serializeComplaint);
}

/**
 * Retrieve full detail for a single complaint if the citizen is one of its reporters.
 */
async function getComplaintDetailForCitizen(complaintId, citizenId) {
  if (!mongoose.isValidObjectId(complaintId)) {
    throw createHttpError(400, 'Invalid complaint ID.');
  }

  const complaint = await Complaint.findById(complaintId);
  if (!complaint) {
    throw createHttpError(404, 'Complaint not found.');
  }

  const isReporter =
    String(complaint.citizenId) === String(citizenId) ||
    (complaint.reporters || []).some(
      (entry) => String(entry.citizenId) === String(citizenId)
    );

  if (!isReporter) {
    throw createHttpError(403, 'You do not have access to this complaint.');
  }

  return serializeComplaint(complaint);
}

module.exports = {
  detectCategoryForCitizen,
  createComplaint,
  getComplaintsForCitizen,
  getComplaintDetailForCitizen,
  serializeComplaint,
};
