require('dotenv').config();

const Official = require('../models/Official');
const { connectDB, disconnectDB } = require('../config/db');
const { hashPassword } = require('../utils/password');

const DEFAULT_OFFICIALS = [
  {
    name: 'PWD District Officer',
    email: 'pwd.tvm@citysense.gov.in',
    departmentCode: 'PWD',
    district: 'Thiruvananthapuram',
    role: 'department_admin',
  },
  {
    name: 'KSEB Section Officer',
    email: 'kseb.tvm@citysense.gov.in',
    departmentCode: 'KSEB',
    district: 'Thiruvananthapuram',
    role: 'department_admin',
  },
  {
    name: 'City Corporation Admin',
    email: 'corp.tvm@citysense.gov.in',
    departmentCode: 'City Corporation',
    district: 'Thiruvananthapuram',
    role: 'department_admin',
  },
];

/**
 * Idempotently seed municipal official accounts directly into MongoDB.
 */
async function seedOfficials(passwordOverride) {
  const defaultPassword =
    passwordOverride || process.env.SEED_OFFICIAL_PASSWORD || 'Official@123';
  const passwordHash = await hashPassword(defaultPassword);

  const results = [];
  for (const entry of DEFAULT_OFFICIALS) {
    const official = await Official.findOneAndUpdate(
      { email: entry.email },
      {
        $setOnInsert: {
          name: entry.name,
          email: entry.email,
          passwordHash,
          departmentCode: entry.departmentCode,
          district: entry.district,
          role: entry.role,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    results.push(official);
  }
  return results;
}

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      const seeded = await seedOfficials();
      console.log(`[Seed] Verified ${seeded.length} official accounts in 'officials' collection:`);
      for (const official of seeded) {
        console.log(`  - ${official.email} (${official.departmentCode}, ${official.district})`);
      }
      await disconnectDB();
    } catch (err) {
      console.error('[Seed] Failed to seed officials:', err);
      await disconnectDB();
      process.exit(1);
    }
  })();
}

module.exports = {
  DEFAULT_OFFICIALS,
  seedOfficials,
};
