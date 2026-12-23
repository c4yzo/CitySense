const { SEVERITY_WEIGHTS } = require('../config/scoring');

/**
 * Compute normalized complaint severity score using diminishing-returns report volume,
 * urban density boost, and AI confirmation tie-breaker.
 */
function calculateSeverityScore({
  reportCount = 1,
  isUrbanArea = false,
  aiVerificationStatus = 'MANUAL_NO_DETECTION',
}) {
  const safeCount = Math.max(1, Number(reportCount) || 1);
  const volumeComponent =
    SEVERITY_WEIGHTS.baseVolume +
    SEVERITY_WEIGHTS.volumeMultiplier * Math.log2(safeCount);
  const urbanBoost = isUrbanArea ? SEVERITY_WEIGHTS.urbanBonus : 0;
  const verificationBoost =
    aiVerificationStatus === 'AI_ACCEPTED'
      ? SEVERITY_WEIGHTS.matchedVerificationBonus
      : 0;

  return Number((volumeComponent + urbanBoost + verificationBoost).toFixed(2));
}

module.exports = {
  calculateSeverityScore,
};
