const Citizen = require('../models/Citizen');
const { extractBearerToken, verifyCitizenToken } = require('../utils/tokens');

/**
 * Authenticate requests coming from the Citizen Flutter app.
 * Strictly isolated to the Citizen collection and citizen JWT realm.
 */
async function citizenAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ message: 'Citizen authentication token required.' });
  }

  let payload;
  try {
    payload = verifyCitizenToken(token);
  } catch {
    return res.status(401).json({ message: 'Invalid or expired citizen session token.' });
  }

  const citizen = await Citizen.findById(payload.sub);
  if (!citizen) {
    return res.status(401).json({ message: 'Citizen account not found.' });
  }
  if (!citizen.isVerified) {
    return res.status(403).json({ message: 'Citizen email is not verified.' });
  }

  req.citizen = citizen;
  return next();
}

module.exports = citizenAuth;
