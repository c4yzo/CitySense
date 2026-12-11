const express = require('express');
const citizenAuth = require('../middleware/citizenAuth');
const {
  register,
  verifyOtp,
  resendOtp,
  login,
  me,
} = require('../controllers/citizenAuthController');

const router = express.Router();

router.post('/register', register);
router.post('/verify-otp', verifyOtp);
router.post('/resend-otp', resendOtp);
router.post('/login', login);
router.get('/me', citizenAuth, me);

module.exports = router;
