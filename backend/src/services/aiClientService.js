const fs = require('fs');
const path = require('path');
const { normalizeCategory } = require('../config/categories');

const DEFAULT_AI_SERVICE_URL = 'http://127.0.0.1:8000';
const DEFAULT_AI_TIMEOUT_MS = 5000;

function getAiServiceUrl() {
  return (process.env.AI_SERVICE_URL || DEFAULT_AI_SERVICE_URL).replace(/\/+$/, '');
}

function getAiTimeoutMs() {
  const parsed = Number(process.env.AI_TIMEOUT_MS || DEFAULT_AI_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_AI_TIMEOUT_MS;
}

/**
 * Call the standalone Python YOLOv8 /predict endpoint for Phase 1 instant category detection.
 * Fails open with detectionStatus: 'AI_UNAVAILABLE' so citizens are never blocked.
 */
async function detectCategoryFromImage({
  filePath,
  buffer,
  filename = 'issue.jpg',
  mimeType = 'image/jpeg',
  fetchImpl = global.fetch,
}) {
  const unavailable = {
    predictedCategory: null,
    confidence: null,
    rawLabel: null,
    detectionStatus: 'AI_UNAVAILABLE',
  };

  if (typeof fetchImpl !== 'function') {
    return unavailable;
  }

  try {
    const imageBytes = buffer || (filePath ? await fs.promises.readFile(filePath) : null);
    if (!imageBytes) {
      return unavailable;
    }

    const formData = new FormData();
    const blob = new Blob([imageBytes], { type: mimeType || 'image/jpeg' });
    formData.append('file', blob, path.basename(filename));

    const response = await fetchImpl(`${getAiServiceUrl()}/predict`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(getAiTimeoutMs()),
    });

    if (!response.ok) {
      return unavailable;
    }

    const payload = await response.json();
    const normalizedPredicted = normalizeCategory(payload?.predictedCategory) || null;
    const numericConfidence = Number.isFinite(Number(payload?.confidence))
      ? Number(payload.confidence)
      : 0;

    if (!normalizedPredicted) {
      return {
        predictedCategory: null,
        confidence: 0,
        rawLabel: payload?.rawLabel ?? null,
        detectionStatus: 'NO_DETECTION',
      };
    }

    return {
      predictedCategory: normalizedPredicted,
      confidence: numericConfidence,
      rawLabel: payload?.rawLabel ?? normalizedPredicted,
      detectionStatus: 'DETECTED',
    };
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[AI Client] Verification unavailable, failing open: ${err.message}`);
    }
    return unavailable;
  }
}

/**
 * Compare Phase 1 AI detection output against the citizen's final confirmed category
 * to derive one of the four override-aware verification states.
 */
function resolveOverrideVerification({ detection, finalCategory }) {
  const normalizedFinal = normalizeCategory(finalCategory);
  const status = detection?.detectionStatus;
  const predicted = normalizeCategory(detection?.predictedCategory) || null;
  const confidence = detection?.confidence ?? null;

  if (status === 'AI_UNAVAILABLE') {
    return {
      aiPredictedCategory: null,
      aiConfidence: null,
      aiVerificationStatus: 'MANUAL_AI_UNAVAILABLE',
      isCategoryConfirmed: false,
    };
  }

  if (status === 'NO_DETECTION' || !predicted) {
    return {
      aiPredictedCategory: null,
      aiConfidence: 0,
      aiVerificationStatus: 'MANUAL_NO_DETECTION',
      isCategoryConfirmed: false,
    };
  }

  if (predicted === normalizedFinal) {
    return {
      aiPredictedCategory: predicted,
      aiConfidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0,
      aiVerificationStatus: 'AI_ACCEPTED',
      isCategoryConfirmed: true,
    };
  }

  return {
    aiPredictedCategory: predicted,
    aiConfidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0,
    aiVerificationStatus: 'USER_OVERRIDDEN',
    isCategoryConfirmed: false,
  };
}

module.exports = {
  detectCategoryFromImage,
  resolveOverrideVerification,
  getAiServiceUrl,
  getAiTimeoutMs,
};
