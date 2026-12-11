const Citizen = require('../models/Citizen');
const Otp = require('../models/Otp');
const { hashPassword } = require('../utils/password');
const { signCitizenToken } = require('../utils/tokens');
const { generateOtpCode, hashOtpCode, sendOtpEmail } = require('../utils/mailer');

const MAX_OTP_ATTEMPTS = 5;

function getOtpExpiryMinutes() {
  const configured = Number(process.env.OTP_EXPIRY_MINUTES || 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 10;
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function serializeCitizen(citizen) {
  return {
    id: citizen._id,
    name: citizen.name,
    email: citizen.email,
    isVerified: citizen.isVerified,
    createdAt: citizen.createdAt,
  };
}

/**
 * Replace any active email-verification OTP for an address and dispatch a fresh code.
 */
async function issueAndSendVerificationOtp(citizen) {
  const expiresInMinutes = getOtpExpiryMinutes();
  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

  await Otp.deleteMany({ email: citizen.email, purpose: 'email_verification' });
  await Otp.create({
    email: citizen.email,
    codeHash: hashOtpCode(code),
    purpose: 'email_verification',
    expiresAt,
  });

  const delivery = await sendOtpEmail({
    email: citizen.email,
    name: citizen.name,
    code,
    expiresInMinutes,
  });

  return { expiresInMinutes, transport: delivery.transport };
}

/**
 * POST /api/auth/citizen/register
 */
async function register(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2) {
    return res.status(400).json({ message: 'Name must be at least 2 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Please provide a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters.' });
  }

  let citizen = await Citizen.findOne({ email });
  if (citizen && citizen.isVerified) {
    return res.status(409).json({ message: 'An account with this email already exists.' });
  }

  const passwordHash = await hashPassword(password);
  const isNewCitizen = !citizen;

  if (isNewCitizen) {
    citizen = await Citizen.create({
      name,
      email,
      passwordHash,
      isVerified: false,
    });
  } else {
    citizen.name = name;
    citizen.passwordHash = passwordHash;
    await citizen.save();
  }

  const { expiresInMinutes, transport } = await issueAndSendVerificationOtp(citizen);

  return res.status(isNewCitizen ? 201 : 200).json({
    message:
      transport === 'console'
        ? 'SMTP is not configured. Verification OTP logged to the backend console.'
        : 'Verification OTP sent to your email.',
    email: citizen.email,
    expiresInMinutes,
    delivery: transport,
  });
}

/**
 * POST /api/auth/citizen/verify-otp
 */
async function verifyOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

  if (!email || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: 'Valid email and 6-digit OTP are required.' });
  }

  const citizen = await Citizen.findOne({ email });
  if (!citizen) {
    return res.status(404).json({ message: 'No citizen registration found for this email.' });
  }
  if (citizen.isVerified) {
    return res.status(400).json({ message: 'Email is already verified. Please log in.' });
  }

  const otpRecord = await Otp.findOne({
    email,
    purpose: 'email_verification',
    expiresAt: { $gt: new Date() },
  });

  if (!otpRecord) {
    return res.status(400).json({ message: 'OTP has expired or was not found. Request a new code.' });
  }

  if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
    await Otp.deleteMany({ email, purpose: 'email_verification' });
    return res.status(429).json({ message: 'Too many invalid OTP attempts. Please request a new code.' });
  }

  if (otpRecord.codeHash !== hashOtpCode(otp)) {
    otpRecord.attempts += 1;
    await otpRecord.save();
    return res.status(400).json({ message: 'Invalid OTP code.' });
  }

  citizen.isVerified = true;
  citizen.verifiedAt = new Date();
  await citizen.save();
  await Otp.deleteMany({ email, purpose: 'email_verification' });

  const token = signCitizenToken(citizen);
  return res.status(200).json({
    message: 'Email verified successfully.',
    token,
    citizen: serializeCitizen(citizen),
  });
}

/**
 * POST /api/auth/citizen/resend-otp
 */
async function resendOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({ message: 'Email is required.' });
  }

  const citizen = await Citizen.findOne({ email });
  if (!citizen) {
    return res.status(404).json({ message: 'No citizen account found for this email.' });
  }
  if (citizen.isVerified) {
    return res.status(400).json({ message: 'Email is already verified. Please log in.' });
  }

  const { expiresInMinutes, transport } = await issueAndSendVerificationOtp(citizen);
  return res.status(200).json({
    message:
      transport === 'console'
        ? 'SMTP is not configured. New verification OTP logged to the backend console.'
        : 'A new verification OTP has been sent to your email.',
    email: citizen.email,
    expiresInMinutes,
    delivery: transport,
  });
}

/**
 * POST /api/auth/citizen/login
 */
async function login(req, res) {
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  const citizen = await Citizen.findOne({ email }).select('+passwordHash');
  if (!citizen || !(await citizen.comparePassword(password))) {
    return res.status(401).json({ message: 'Invalid email or password.' });
  }

  if (!citizen.isVerified) {
    const { expiresInMinutes, transport } = await issueAndSendVerificationOtp(citizen);
    return res.status(403).json({
      message:
        transport === 'console'
          ? 'Email not verified. A fresh OTP was logged to the backend console.'
          : 'Email not verified. A fresh verification OTP has been sent to your email.',
      needsVerification: true,
      email: citizen.email,
      expiresInMinutes,
      delivery: transport,
    });
  }

  const token = signCitizenToken(citizen);
  return res.status(200).json({
    message: 'Login successful.',
    token,
    citizen: serializeCitizen(citizen),
  });
}

/**
 * GET /api/auth/citizen/me
 */
async function me(req, res) {
  return res.status(200).json({
    citizen: serializeCitizen(req.citizen),
  });
}

module.exports = {
  register,
  verifyOtp,
  resendOtp,
  login,
  me,
};
