const Official = require('../models/Official');
const { getCategoriesForDepartment } = require('../config/categories');
const { extractBearerToken, verifyOfficialToken } = require('../utils/tokens');

/**
 * Authenticate requests coming from the Department Official Web Portal.
 * Strictly isolated to the Official collection and attaches department scoping
 * to every request so officials can only query their mapped categories.
 */
async function officialAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ message: 'Official authentication token required.' });
  }

  let payload;
  try {
    payload = verifyOfficialToken(token);
  } catch {
    return res.status(401).json({ message: 'Invalid or expired official session token.' });
  }

  const official = await Official.findById(payload.sub);
  if (!official || !official.isActive) {
    return res.status(401).json({ message: 'Official account not found or inactive.' });
  }

  req.official = official;
  req.departmentScope = {
    departmentCode: official.departmentCode,
    district: official.district,
    allowedCategories: getCategoriesForDepartment(official.departmentCode),
  };
  return next();
}

module.exports = officialAuth;
