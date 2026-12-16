const mongoose = require('mongoose');
const Complaint = require('../models/Complaint');
const {
  CATEGORY_CONFIG,
  normalizeCategory,
  isValidCategory,
  getDepartmentForCategory,
} = require('../config/categories');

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
    aiVerificationStatus: doc.aiVerificationStatus,
    isCategoryConfirmed: doc.isCategoryConfirmed,
    location: doc.location,
    district: doc.district,
    locality: doc.locality,
    beforeImageUrl: doc.beforeImageUrl,
    afterImageUrl: doc.afterImageUrl,
    reportCount: doc.reportCount,
    reporters: (doc.reporters || []).map((entry) => ({
      citizenId: entry.citizenId,
      note: entry.note,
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
 * Create a new civic complaint record.
 * Step 3 will plug AI category verification, GPS deduplication, and severity calculation here.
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

  const complaint = await Complaint.create({
    citizenId,
    reporters: [
      {
        citizenId,
        note: trimmedDescription,
        reportedAt: new Date(),
      },
    ],
    description: trimmedDescription,
    userCategory: normalizedCategory,
    aiVerificationStatus: 'Unverified',
    isCategoryConfirmed: false,
    location: {
      type: 'Point',
      coordinates: [lng, lat],
    },
    district: cleanDistrict,
    locality: cleanLocality,
    beforeImageUrl,
    reportCount: 1,
    severityScore: 1,
    assignedDepartment,
    status: 'Pending',
  });

  return serializeComplaint(complaint);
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
  createComplaint,
  getComplaintsForCitizen,
  getComplaintDetailForCitizen,
  serializeComplaint,
};
