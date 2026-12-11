const Official = require('../models/Official');
const { getCategoriesForDepartment } = require('../config/categories');
const { signOfficialToken } = require('../utils/tokens');

function serializeOfficial(official) {
  return {
    id: official._id,
    name: official.name,
    email: official.email,
    departmentCode: official.departmentCode,
    district: official.district,
    role: official.role,
    allowedCategories: getCategoriesForDepartment(official.departmentCode),
  };
}

/**
 * POST /api/auth/official/login
 * No public registration endpoint exists for officials; accounts are seeded directly in DB.
 */
async function login(req, res) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  const official = await Official.findOne({ email }).select('+passwordHash');
  if (!official || !(await official.comparePassword(password))) {
    return res.status(401).json({ message: 'Invalid official credentials.' });
  }

  if (!official.isActive) {
    return res.status(403).json({ message: 'Official account is deactivated.' });
  }

  const token = signOfficialToken(official);
  return res.status(200).json({
    message: 'Official login successful.',
    token,
    official: serializeOfficial(official),
  });
}

/**
 * GET /api/auth/official/me
 */
async function me(req, res) {
  return res.status(200).json({
    official: serializeOfficial(req.official),
    departmentScope: req.departmentScope,
  });
}

module.exports = {
  login,
  me,
};
