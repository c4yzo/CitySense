const complaintService = require('../services/complaintService');
const { removeUploadedMedia } = require('../middleware/upload');

/**
 * POST /api/complaints/detect-category
 * Stateless Phase 1 endpoint: analyzes an in-memory photo via the Python AI service
 * without writing any files to disk or creating a database record.
 */
async function detectCategory(req, res) {
  const result = await complaintService.detectCategoryForCitizen({
    citizenId: req.citizen._id,
    buffer: req.file?.buffer,
    filename: req.file?.originalname,
    mimeType: req.file?.mimetype,
  });
  return res.status(200).json(result);
}

/**
 * POST /api/complaints
 * Accepts multipart photo upload plus description, category, coordinates, optional locality/district,
 * and optional Phase 1 aiDetectionToken.
 */
async function createComplaint(req, res, next) {
  try {
    const { complaint, isDuplicateMerged } = await complaintService.createComplaint({
      citizenId: req.citizen._id,
      description: req.body?.description,
      category: req.body?.category,
      longitude: req.body?.longitude,
      latitude: req.body?.latitude,
      district: req.body?.district,
      locality: req.body?.locality,
      beforeImageUrl: req.uploadedMediaUrl,
      uploadedFilePath: req.file?.path,
      uploadedFilename: req.file?.originalname,
      uploadedMimeType: req.file?.mimetype,
      aiDetectionToken: req.body?.aiDetectionToken,
    });

    return res.status(isDuplicateMerged ? 200 : 201).json({
      message: isDuplicateMerged
        ? `Your report was grouped into an existing nearby issue (${complaint.reportCount} total reports).`
        : 'Complaint submitted successfully.',
      complaint,
      isDuplicateMerged,
      reportCount: complaint.reportCount,
    });
  } catch (err) {
    await removeUploadedMedia(req.uploadedMediaUrl);
    return next(err);
  }
}

/**
 * GET /api/complaints/mine
 */
async function getMyComplaints(req, res) {
  const complaints = await complaintService.getComplaintsForCitizen(req.citizen._id);
  return res.status(200).json({ complaints });
}

/**
 * GET /api/complaints/:id
 */
async function getComplaintDetail(req, res) {
  const complaint = await complaintService.getComplaintDetailForCitizen(
    req.params.id,
    req.citizen._id
  );
  return res.status(200).json({ complaint });
}

module.exports = {
  detectCategory,
  createComplaint,
  getMyComplaints,
  getComplaintDetail,
};
