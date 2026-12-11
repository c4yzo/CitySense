const crypto = require('crypto');
const nodemailer = require('nodemailer');

let cachedTransporter = null;
let otpObserver = null;

/**
 * Register a callback invoked whenever an OTP email is dispatched (used by tests).
 */
function setOtpObserver(fn) {
  otpObserver = typeof fn === 'function' ? fn : null;
}

/**
 * Generate a cryptographically random 6-digit numeric OTP.
 */
function generateOtpCode() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Hash an OTP code with SHA-256 before storing it in MongoDB.
 */
function hashOtpCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

/**
 * Return true when real SMTP credentials/host are configured in environment.
 */
function isSmtpConfigured() {
  return Boolean(
    (process.env.SMTP_HOST && process.env.SMTP_HOST.trim()) ||
      (process.env.SMTP_SERVICE && process.env.SMTP_SERVICE.trim())
  );
}

/**
 * Build or return the configured Nodemailer transporter when SMTP is configured.
 */
function getTransporter() {
  if (!isSmtpConfigured()) {
    return null;
  }
  if (!cachedTransporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    const hasExplicitSecure =
      typeof process.env.SMTP_SECURE === 'string' && process.env.SMTP_SECURE.trim() !== '';
    const secure = hasExplicitSecure ? process.env.SMTP_SECURE === 'true' : port === 465;

    const transportConfig = process.env.SMTP_SERVICE
      ? { service: process.env.SMTP_SERVICE.trim() }
      : {
          host: process.env.SMTP_HOST.trim(),
          port,
          secure,
        };

    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      transportConfig.auth = {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS,
      };
    }

    cachedTransporter = nodemailer.createTransport(transportConfig);
  }
  return cachedTransporter;
}

/**
 * Reset cached transporter (useful for tests when env vars change).
 */
function resetTransporter() {
  cachedTransporter = null;
}

/**
 * Verify SMTP setup on server startup and log clear diagnostics.
 */
async function verifyMailerConfig() {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn(
      '[Mailer] SMTP is NOT configured (SMTP_HOST/SMTP_SERVICE empty in backend/.env). OTP codes will be logged to this console instead of sending emails.'
    );
    return false;
  }

  try {
    await transporter.verify();
    console.log(
      `[Mailer] SMTP ready (${process.env.SMTP_SERVICE || process.env.SMTP_HOST}) as ${process.env.SMTP_USER || 'anonymous'}`
    );
    return true;
  } catch (err) {
    console.error(`[Mailer] SMTP verification failed: ${err.message}`);
    return false;
  }
}

/**
 * Dispatch an OTP verification email (or log to console when SMTP is unconfigured in dev).
 */
async function sendOtpEmail({ email, name, code, expiresInMinutes }) {
  const subject = 'CitySense Email Verification Code';
  const text = [
    `Hello ${name || 'Citizen'},`,
    '',
    `Your CitySense verification OTP is: ${code}`,
    `This code expires in ${expiresInMinutes} minutes.`,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #0F766E;">CitySense Verification</h2>
      <p>Hello ${name || 'Citizen'},</p>
      <p>Your CitySense email verification OTP is:</p>
      <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827;">${code}</p>
      <p>This code expires in <strong>${expiresInMinutes} minutes</strong>.</p>
      <p style="color: #6B7280; font-size: 12px;">If you did not request this, you can safely ignore this email.</p>
    </div>
  `;

  if (otpObserver) {
    otpObserver({ email, name, code, expiresInMinutes });
  }

  const transporter = getTransporter();
  if (!transporter) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[OTP-DEV] Verification code for ${email}: ${code} (expires in ${expiresInMinutes}m)`);
    }
    return { delivered: true, transport: 'console' };
  }

  const defaultFrom = process.env.SMTP_USER
    ? `CitySense <${process.env.SMTP_USER.trim()}>`
    : 'CitySense <no-reply@citysense.local>';

  try {
    await transporter.sendMail({
      from: (process.env.SMTP_FROM && process.env.SMTP_FROM.trim()) || defaultFrom,
      to: email,
      subject,
      text,
      html,
    });
  } catch (err) {
    console.error(`[Mailer] Failed to send OTP email to ${email}: ${err.message}`);
    const mailError = new Error('Failed to send verification email. Check SMTP configuration.');
    mailError.status = 502;
    throw mailError;
  }

  return { delivered: true, transport: 'smtp' };
}

module.exports = {
  generateOtpCode,
  hashOtpCode,
  sendOtpEmail,
  setOtpObserver,
  isSmtpConfigured,
  verifyMailerConfig,
  resetTransporter,
};
