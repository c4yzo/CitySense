const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const CITIZEN_AUDIENCE = 'citysense-citizen';
const OFFICIAL_AUDIENCE = 'citysense-official';
const AI_DETECTION_AUDIENCE = 'citysense-ai-detection';

/**
 * Resolve JWT signing secret for an isolated client realm.
 */
function getSecret(envVarName, devFallback) {
  const secret = process.env[envVarName];
  if (secret && secret.trim()) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required environment variable: ${envVarName}`);
  }
  return devFallback;
}

function getCitizenSecret() {
  return getSecret('CITIZEN_JWT_SECRET', 'citysense-dev-citizen-secret-only');
}

function getOfficialSecret() {
  return getSecret('OFFICIAL_JWT_SECRET', 'citysense-dev-official-secret-only');
}

/**
 * Issue a JWT strictly scoped to citizen mobile endpoints.
 */
function signCitizenToken(citizen) {
  return jwt.sign(
    {
      sub: String(citizen._id),
      email: citizen.email,
      tokenType: 'citizen',
    },
    getCitizenSecret(),
    {
      expiresIn: process.env.CITIZEN_JWT_EXPIRES_IN || '7d',
      audience: CITIZEN_AUDIENCE,
      issuer: 'citysense-api',
    }
  );
}

/**
 * Verify a citizen JWT and enforce realm claims.
 */
function verifyCitizenToken(token) {
  const payload = jwt.verify(token, getCitizenSecret(), {
    audience: CITIZEN_AUDIENCE,
    issuer: 'citysense-api',
  });
  if (payload.tokenType !== 'citizen') {
    throw new Error('Invalid token type for citizen realm');
  }
  return payload;
}

/**
 * Issue a JWT strictly scoped to official dashboard endpoints.
 */
function signOfficialToken(official) {
  return jwt.sign(
    {
      sub: String(official._id),
      email: official.email,
      departmentCode: official.departmentCode,
      district: official.district,
      role: official.role,
      tokenType: 'official',
    },
    getOfficialSecret(),
    {
      expiresIn: process.env.OFFICIAL_JWT_EXPIRES_IN || '12h',
      audience: OFFICIAL_AUDIENCE,
      issuer: 'citysense-api',
    }
  );
}

/**
 * Verify an official JWT and enforce realm claims.
 */
function verifyOfficialToken(token) {
  const payload = jwt.verify(token, getOfficialSecret(), {
    audience: OFFICIAL_AUDIENCE,
    issuer: 'citysense-api',
  });
  if (payload.tokenType !== 'official') {
    throw new Error('Invalid token type for official realm');
  }
  return payload;
}

/**
 * Extract the bearer JWT from an Express Authorization header.
 */
function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token || null;
}

/**
 * Compute SHA-256 hex digest for uploaded image bytes to bind Phase 1 AI results to Phase 2 submissions.
 */
function hashImageBytes(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Sign a short-lived Phase 1 AI detection token so final submission avoids running YOLO twice.
 */
function signAiDetectionToken({
  citizenId,
  predictedCategory,
  confidence,
  detectionStatus,
  imageHash,
}) {
  return jwt.sign(
    {
      sub: String(citizenId),
      predictedCategory: predictedCategory || null,
      confidence: confidence ?? null,
      detectionStatus,
      imageHash,
      tokenType: 'ai_detection',
    },
    getCitizenSecret(),
    {
      expiresIn: process.env.AI_DETECTION_TOKEN_EXPIRES_IN || '15m',
      audience: AI_DETECTION_AUDIENCE,
      issuer: 'citysense-api',
    }
  );
}

/**
 * Verify a Phase 1 AI detection token against the submitting citizen and image SHA-256 hash.
 * Returns null if missing, expired, tampered, or bound to a different image.
 */
function verifyAiDetectionToken(token, { citizenId, imageHash }) {
  if (!token || typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, getCitizenSecret(), {
      audience: AI_DETECTION_AUDIENCE,
      issuer: 'citysense-api',
    });
    if (
      payload.tokenType !== 'ai_detection' ||
      String(payload.sub) !== String(citizenId) ||
      payload.imageHash !== imageHash
    ) {
      return null;
    }
    return {
      predictedCategory: payload.predictedCategory || null,
      confidence: payload.confidence ?? null,
      detectionStatus: payload.detectionStatus,
    };
  } catch {
    return null;
  }
}

module.exports = {
  signCitizenToken,
  verifyCitizenToken,
  signOfficialToken,
  verifyOfficialToken,
  extractBearerToken,
  hashImageBytes,
  signAiDetectionToken,
  verifyAiDetectionToken,
};
