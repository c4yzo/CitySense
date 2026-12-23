const express = require('express');
const citizenAuth = require('../middleware/citizenAuth');
const { uploadComplaintPhoto, uploadDetectionPhoto } = require('../middleware/upload');
const {
  detectCategory,
  createComplaint,
  getMyComplaints,
  getComplaintDetail,
} = require('../controllers/complaintController');

const router = express.Router();

router.use(citizenAuth);

router.post('/detect-category', uploadDetectionPhoto, detectCategory);
router.post('/', uploadComplaintPhoto, createComplaint);
router.get('/mine', getMyComplaints);
router.get('/:id', getComplaintDetail);

module.exports = router;
