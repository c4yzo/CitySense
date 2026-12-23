process.env.NODE_ENV = 'test';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
process.env.UPLOADS_DIR = path.join(os.tmpdir(), `citysense-uploads-complaints-${process.pid}`);
process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Citizen = require('../src/models/Citizen');
const Official = require('../src/models/Official');
const Complaint = require('../src/models/Complaint');
const { signCitizenToken, signOfficialToken } = require('../src/utils/tokens');
const { removeUploadedMedia } = require('../src/middleware/upload');

const TEST_MONGO_URI =
  process.env.COMPLAINTS_TEST_MONGO_URI ||
  'mongodb://127.0.0.1:27017/citysense_test_complaints';

// Minimal valid 1x1 PNG bytes for multipart upload testing.
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

describe('CitySense Step 2 Citizen Complaint Submission Pipeline', () => {
  const createdMediaUrls = [];
  let citizenA;
  let citizenB;
  let citizenAToken;
  let citizenBToken;

  before(async () => {
    await connectDB(TEST_MONGO_URI);
    await Promise.all([
      Citizen.syncIndexes(),
      Official.syncIndexes(),
      Complaint.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    await Promise.all([
      Citizen.deleteMany({}),
      Official.deleteMany({}),
      Complaint.deleteMany({}),
    ]);

    citizenA = await Citizen.create({
      name: 'Citizen A',
      email: 'citizena@example.com',
      passwordHash: 'hashed',
      isVerified: true,
    });
    citizenB = await Citizen.create({
      name: 'Citizen B',
      email: 'citizenb@example.com',
      passwordHash: 'hashed',
      isVerified: true,
    });

    citizenAToken = signCitizenToken(citizenA);
    citizenBToken = signCitizenToken(citizenB);
  });

  after(async () => {
    for (const url of createdMediaUrls) {
      await removeUploadedMedia(url);
    }
    fs.rmSync(process.env.UPLOADS_DIR, { recursive: true, force: true });
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDB();
  });

  it('serves dynamic categories from the central mapping config', async () => {
    const res = await request(app).get('/api/categories');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.categories));
    const pothole = res.body.categories.find((c) => c.key === 'pothole');
    assert.ok(pothole);
    assert.equal(pothole.department, 'PWD');
  });

  it('rejects unauthenticated or official-scoped access to citizen complaint routes', async () => {
    const unauth = await request(app).get('/api/complaints/mine');
    assert.equal(unauth.status, 401);

    const official = await Official.create({
      name: 'PWD Officer',
      email: 'pwd.test@citysense.gov.in',
      passwordHash: 'hashed',
      departmentCode: 'PWD',
      district: 'Thiruvananthapuram',
    });
    const officialToken = signOfficialToken(official);

    const wrongRealm = await request(app)
      .get('/api/complaints/mine')
      .set('Authorization', `Bearer ${officialToken}`);
    assert.equal(wrongRealm.status, 401);
  });

  it('uploads issue photo, enforces [lng, lat] GeoJSON, populates reporters, and serves media', async () => {
    const createRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${citizenAToken}`)
      .field('description', 'Waterlogged pothole near MG Road junction')
      .field('category', 'pothole')
      .field('longitude', '76.9492')
      .field('latitude', '8.5061')
      .field('district', 'Thiruvananthapuram')
      .field('locality', 'MG Road')
      .attach('photo', TINY_PNG_BUFFER, {
        filename: 'pothole.png',
        contentType: 'image/png',
      });

    assert.equal(createRes.status, 201);
    const created = createRes.body.complaint;
    createdMediaUrls.push(created.beforeImageUrl);

    assert.equal(created.userCategory, 'pothole');
    assert.equal(created.assignedDepartment, 'PWD');
    assert.equal(created.status, 'Pending');
    assert.equal(created.aiVerificationStatus, 'MANUAL_AI_UNAVAILABLE');
    assert.equal(created.isUrbanArea, true);
    assert.equal(created.reportCount, 1);
    assert.equal(created.severityScore, 25);
    assert.equal(created.district, 'Thiruvananthapuram');
    assert.equal(created.locality, 'MG Road');
    assert.deepEqual(created.location, {
      type: 'Point',
      coordinates: [76.9492, 8.5061],
    });
    assert.equal(created.reporters.length, 1);
    assert.equal(String(created.reporters[0].citizenId), String(citizenA._id));
    assert.equal(created.reporters[0].note, 'Waterlogged pothole near MG Road junction');
    assert.ok(created.beforeImageUrl.startsWith('/uploads/complaints/'));

    // Static uploaded image must be accessible
    const mediaRes = await request(app).get(created.beforeImageUrl);
    assert.equal(mediaRes.status, 200);
    assert.match(mediaRes.headers['content-type'], /image\/png/);

    // Verify stored document in MongoDB
    const dbDoc = await Complaint.findById(created.id).lean();
    assert.deepEqual(dbDoc.location.coordinates, [76.9492, 8.5061]);
    assert.equal(dbDoc.reporters.length, 1);
  });

  it('rejects missing photo, invalid file type, and bad coordinates cleanly', async () => {
    const noPhotoRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${citizenAToken}`)
      .field('description', 'Broken streetlight')
      .field('category', 'streetlight')
      .field('longitude', '76.94')
      .field('latitude', '8.50');
    assert.equal(noPhotoRes.status, 400);

    const badMimeRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${citizenAToken}`)
      .field('description', 'Broken streetlight')
      .field('category', 'streetlight')
      .field('longitude', '76.94')
      .field('latitude', '8.50')
      .attach('photo', Buffer.from('not an image'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    assert.equal(badMimeRes.status, 400);

    const badCoordsRes = await request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${citizenAToken}`)
      .field('description', 'Broken streetlight')
      .field('category', 'streetlight')
      .field('longitude', '999')
      .field('latitude', '8.50')
      .attach('photo', TINY_PNG_BUFFER, {
        filename: 'light.png',
        contentType: 'image/png',
      });
    assert.equal(badCoordsRes.status, 400);
  });

  it('lists My Reports by reporters array newest-first and enforces detail authorization', async () => {
    const older = await Complaint.create({
      citizenId: citizenA._id,
      reporters: [{ citizenId: citizenA._id, note: 'Older issue' }],
      description: 'Older issue',
      userCategory: 'garbage',
      location: { type: 'Point', coordinates: [76.93, 8.52] },
      beforeImageUrl: '/uploads/complaints/older.png',
      assignedDepartment: 'City Corporation',
      createdAt: new Date(Date.now() - 60000),
    });

    // Simulate a merged duplicate complaint originally created by Citizen B where Citizen A is in reporters
    const mergedForA = await Complaint.create({
      citizenId: citizenB._id,
      reporters: [
        { citizenId: citizenB._id, note: 'Initial flood report' },
        { citizenId: citizenA._id, note: 'Also flooded here' },
      ],
      description: 'Initial flood report',
      userCategory: 'flooding',
      location: { type: 'Point', coordinates: [76.94, 8.51] },
      beforeImageUrl: '/uploads/complaints/merged.png',
      reportCount: 2,
      severityScore: 2,
      assignedDepartment: 'City Corporation',
    });

    const mineRes = await request(app)
      .get('/api/complaints/mine')
      .set('Authorization', `Bearer ${citizenAToken}`);

    assert.equal(mineRes.status, 200);
    assert.equal(mineRes.body.complaints.length, 2);
    assert.equal(String(mineRes.body.complaints[0].id), String(mergedForA._id));
    assert.equal(mineRes.body.complaints[0].reportCount, 2);
    assert.equal(String(mineRes.body.complaints[1].id), String(older._id));

    // Citizen A can view detail of merged complaint
    const detailOk = await request(app)
      .get(`/api/complaints/${mergedForA._id}`)
      .set('Authorization', `Bearer ${citizenAToken}`);
    assert.equal(detailOk.status, 200);
    assert.equal(detailOk.body.complaint.assignedDepartment, 'City Corporation');

    // Citizen B cannot view Citizen A's private unmerged complaint
    const detailForbidden = await request(app)
      .get(`/api/complaints/${older._id}`)
      .set('Authorization', `Bearer ${citizenBToken}`);
    assert.equal(detailForbidden.status, 403);
  });
});
