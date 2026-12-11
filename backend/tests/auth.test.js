process.env.NODE_ENV = 'test';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const {
  getDepartmentForCategory,
  getCategoriesForDepartment,
  isValidCategory,
} = require('../src/config/categories');
const Citizen = require('../src/models/Citizen');
const Official = require('../src/models/Official');
const Otp = require('../src/models/Otp');
const Complaint = require('../src/models/Complaint');
const { setOtpObserver, resetTransporter } = require('../src/utils/mailer');
const { seedOfficials } = require('../src/seeds/seedOfficials');

const TEST_MONGO_URI =
  process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/citysense_test';

describe('CitySense Step 1 Backend Core & Isolated Auth', () => {
  let lastOtpPayload = null;

  before(async () => {
    // Keep tests isolated from developer SMTP credentials in .env.
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_SERVICE;
    resetTransporter();

    await connectDB(TEST_MONGO_URI);
    await Promise.all([
      Citizen.syncIndexes(),
      Official.syncIndexes(),
      Otp.syncIndexes(),
      Complaint.syncIndexes(),
    ]);
    setOtpObserver((payload) => {
      lastOtpPayload = payload;
    });
  });

  beforeEach(async () => {
    lastOtpPayload = null;
    await Promise.all([
      Citizen.deleteMany({}),
      Official.deleteMany({}),
      Otp.deleteMany({}),
      Complaint.deleteMany({}),
    ]);
  });

  after(async () => {
    setOtpObserver(null);
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDB();
  });

  it('maps provisional categories to departments centrally', () => {
    assert.equal(getDepartmentForCategory('pothole'), 'PWD');
    assert.equal(getDepartmentForCategory('POTHOLE'), 'PWD');
    assert.equal(getDepartmentForCategory('garbage'), 'City Corporation');
    assert.equal(getDepartmentForCategory('flooding'), 'City Corporation');
    assert.equal(getDepartmentForCategory('streetlight'), 'KSEB');
    assert.equal(getDepartmentForCategory('unknown'), null);
    assert.equal(isValidCategory('pothole'), true);
    assert.equal(isValidCategory('unknown'), false);
    assert.deepEqual(getCategoriesForDepartment('City Corporation'), ['garbage', 'flooding']);
  });

  it('configures TTL index on OTPs and 2dsphere index on Complaints', async () => {
    const otpIndexes = await Otp.collection.indexes();
    const ttlIndex = otpIndexes.find((idx) => idx.key?.expiresAt === 1);
    assert.ok(ttlIndex, 'Expected expiresAt index on otps');
    assert.equal(ttlIndex.expireAfterSeconds, 0);

    const complaintIndexes = await Complaint.collection.indexes();
    const geoIndex = complaintIndexes.find((idx) => idx.key?.location === '2dsphere');
    assert.ok(geoIndex, 'Expected 2dsphere index on complaints.location');
  });

  it('completes citizen registration -> OTP verification -> login -> /me session check', async () => {
    const regRes = await request(app).post('/api/auth/citizen/register').send({
      name: 'Asha Nair',
      email: 'asha@example.com',
      password: 'Password123',
    });

    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.email, 'asha@example.com');
    assert.equal(regRes.body.delivery, 'console');
    assert.ok(lastOtpPayload && /^\d{6}$/.test(lastOtpPayload.code));

    // Unverified citizen cannot log in before verifying OTP, and gets a fresh OTP
    const firstOtp = lastOtpPayload.code;
    lastOtpPayload = null;
    const prematureLogin = await request(app).post('/api/auth/citizen/login').send({
      email: 'asha@example.com',
      password: 'Password123',
    });
    assert.equal(prematureLogin.status, 403);
    assert.equal(prematureLogin.body.needsVerification, true);
    assert.equal(prematureLogin.body.delivery, 'console');
    assert.ok(lastOtpPayload && /^\d{6}$/.test(lastOtpPayload.code));
    assert.ok(firstOtp);

    // Wrong OTP fails
    const badOtpRes = await request(app).post('/api/auth/citizen/verify-otp').send({
      email: 'asha@example.com',
      otp: '000000',
    });
    if (lastOtpPayload.code !== '000000') {
      assert.equal(badOtpRes.status, 400);
    }

    // Valid OTP activates citizen and issues token
    const verifyRes = await request(app).post('/api/auth/citizen/verify-otp').send({
      email: 'asha@example.com',
      otp: lastOtpPayload.code,
    });
    assert.equal(verifyRes.status, 200);
    assert.ok(verifyRes.body.token);
    assert.equal(verifyRes.body.citizen.isVerified, true);

    // Citizen can log in and hit /me
    const loginRes = await request(app).post('/api/auth/citizen/login').send({
      email: 'asha@example.com',
      password: 'Password123',
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.token);

    const meRes = await request(app)
      .get('/api/auth/citizen/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.citizen.email, 'asha@example.com');
  });

  it('enforces strict isolation between Citizen and Official auth realms and has no official signup', async () => {
    await seedOfficials('Official@123');

    // No public registration route for officials
    const signupRes = await request(app).post('/api/auth/official/register').send({
      name: 'Fake Official',
      email: 'fake@citysense.gov.in',
      password: 'Password123',
    });
    assert.equal(signupRes.status, 404);

    // Register & verify a citizen
    await request(app).post('/api/auth/citizen/register').send({
      name: 'Citizen User',
      email: 'citizen@example.com',
      password: 'Password123',
    });
    const verifyRes = await request(app).post('/api/auth/citizen/verify-otp').send({
      email: 'citizen@example.com',
      otp: lastOtpPayload.code,
    });
    const citizenToken = verifyRes.body.token;

    // Citizen token MUST be rejected by Official middleware
    const citizenOnOfficialRoute = await request(app)
      .get('/api/auth/official/me')
      .set('Authorization', `Bearer ${citizenToken}`);
    assert.equal(citizenOnOfficialRoute.status, 401);

    // Seeded official logs in and receives department-scoped session
    const officialLogin = await request(app).post('/api/auth/official/login').send({
      email: 'corp.tvm@citysense.gov.in',
      password: 'Official@123',
    });
    assert.equal(officialLogin.status, 200);
    assert.equal(officialLogin.body.official.departmentCode, 'City Corporation');
    assert.deepEqual(officialLogin.body.official.allowedCategories, ['garbage', 'flooding']);

    const officialToken = officialLogin.body.token;

    const officialMe = await request(app)
      .get('/api/auth/official/me')
      .set('Authorization', `Bearer ${officialToken}`);
    assert.equal(officialMe.status, 200);
    assert.equal(officialMe.body.departmentScope.departmentCode, 'City Corporation');
    assert.deepEqual(officialMe.body.departmentScope.allowedCategories, ['garbage', 'flooding']);

    // Official token MUST be rejected by Citizen middleware
    const officialOnCitizenRoute = await request(app)
      .get('/api/auth/citizen/me')
      .set('Authorization', `Bearer ${officialToken}`);
    assert.equal(officialOnCitizenRoute.status, 401);
  });

  it('validates Complaint skeleton GeoJSON coordinates and default lifecycle fields', async () => {
    const citizen = await Citizen.create({
      name: 'Geo Tester',
      email: 'geo@example.com',
      passwordHash: 'hashed',
      isVerified: true,
    });

    const complaint = await Complaint.create({
      citizenId: citizen._id,
      description: 'Deep pothole near main junction',
      userCategory: 'pothole',
      location: {
        type: 'Point',
        coordinates: [76.9366, 8.5241],
      },
      assignedDepartment: getDepartmentForCategory('pothole'),
    });

    assert.equal(complaint.status, 'Pending');
    assert.equal(complaint.reportCount, 1);
    assert.equal(complaint.severityScore, 0);
    assert.equal(complaint.isCategoryConfirmed, false);
    assert.equal(complaint.assignedDepartment, 'PWD');

    await assert.rejects(
      () =>
        Complaint.create({
          citizenId: citizen._id,
          description: 'Invalid coordinate complaint',
          userCategory: 'pothole',
          location: {
            type: 'Point',
            coordinates: [200, 95],
          },
          assignedDepartment: 'PWD',
        }),
      /ValidationError/
    );
  });
});
