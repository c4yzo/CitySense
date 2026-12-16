const express = require('express');
const citizenAuth = require('../middleware/citizenAuth');
const { uploadComplaintPhoto } = require('../middleware/upload');
const {
  createComplaint,
  getMyComplaints,
  getComplaintDetail,
} = require('../controllers/complaintController');

const router = express.Router();

router.use(citizenAuth);

router.post('/', uploadComplaintPhoto, createComplaint);
router.get('/mine', getMyComplaints);
router.get('/:id', getComplaintDetail);

module.exports = router;
