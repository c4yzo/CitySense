const complaintService = require('../services/complaintService');
const { removeUploadedMedia } = require('../middleware/upload');

/**
 * POST /api/complaints
 * Accepts multipart photo upload plus description, category, coordinates, and optional locality/district.
 */
async function createComplaint(req, res, next) {
  try {
    const complaint = await complaintService.createComplaint({
      citizenId: req.citizen._id,
      description: req.body?.description,
      category: req.body?.category,
      longitude: req.body?.longitude,
      latitude: req.body?.latitude,
      district: req.body?.district,
      locality: req.body?.locality,
      beforeImageUrl: req.uploadedMediaUrl,
    });

    return res.status(201).json({
      message: 'Complaint submitted successfully.',
      complaint,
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
  createComplaint,
  getMyComplaints,
  getComplaintDetail,
};
