process.env.NODE_ENV = 'test';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
process.env.UPLOADS_DIR = path.join(os.tmpdir(), `citysense-uploads-step3-${process.pid}`);

const http = require('node:http');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const Citizen = require('../src/models/Citizen');
const Complaint = require('../src/models/Complaint');
const { signCitizenToken } = require('../src/utils/tokens');
const {
  COMPLAINT_UPLOADS_DIR,
  removeUploadedMedia,
} = require('../src/middleware/upload');
const { calculateSeverityScore } = require('../src/utils/severityCalculator');
const { evaluateUrbanZone } = require('../src/config/scoring');
const { resolveOverrideVerification } = require('../src/services/aiClientService');

const TEST_MONGO_URI =
  process.env.STEP3_TEST_MONGO_URI ||
  'mongodb://127.0.0.1:27017/citysense_test_step3';

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const ALT_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAQAAABFaP0WAAAADklEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=',
  'base64'
);

describe('CitySense Step 3 Two-Phase AI Detection, Override States, Deduplication, and Severity', () => {
  const createdMediaUrls = [];
  let mockAiServer;
  let mockAiPort;
  let mockAiHandler;
  let aiCallCount = 0;
  let citizenA;
  let citizenB;
  let tokenA;
  let tokenB;

  before(async () => {
    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          predictedCategory: 'pothole',
          confidence: 0.91,
          rawLabel: 'pothole',
          detections: [],
        })
      );
    };

    mockAiServer = http.createServer((req, res) => {
      aiCallCount += 1;
      return mockAiHandler(req, res);
    });
    await new Promise((resolve) => {
      mockAiServer.listen(0, '127.0.0.1', () => {
        mockAiPort = mockAiServer.address().port;
        resolve();
      });
    });

    process.env.AI_SERVICE_URL = `http://127.0.0.1:${mockAiPort}`;
    process.env.AI_TIMEOUT_MS = '1500';

    await connectDB(TEST_MONGO_URI);
    await Promise.all([Citizen.syncIndexes(), Complaint.syncIndexes()]);
  });

  beforeEach(async () => {
    aiCallCount = 0;
    await Promise.all([Citizen.deleteMany({}), Complaint.deleteMany({})]);

    citizenA = await Citizen.create({
      name: 'Citizen Alpha',
      email: 'alpha@example.com',
      passwordHash: 'hashed',
      isVerified: true,
    });
    citizenB = await Citizen.create({
      name: 'Citizen Beta',
      email: 'beta@example.com',
      passwordHash: 'hashed',
      isVerified: true,
    });

    tokenA = signCitizenToken(citizenA);
    tokenB = signCitizenToken(citizenB);
  });

  after(async () => {
    for (const url of createdMediaUrls) {
      await removeUploadedMedia(url);
    }
    fs.rmSync(process.env.UPLOADS_DIR, { recursive: true, force: true });
    if (mockAiServer) {
      await new Promise((resolve) => mockAiServer.close(resolve));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDB();
  });

  function detectCategory(token, photoBuffer = TINY_PNG_BUFFER) {
    return request(app)
      .post('/api/complaints/detect-category')
      .set('Authorization', `Bearer ${token}`)
      .attach('photo', photoBuffer, {
        filename: 'issue.png',
        contentType: 'image/png',
      });
  }

  function submitComplaint(token, fields, photoBuffer = TINY_PNG_BUFFER) {
    const req = request(app)
      .post('/api/complaints')
      .set('Authorization', `Bearer ${token}`)
      .field('description', fields.description)
      .field('category', fields.category)
      .field('longitude', String(fields.longitude))
      .field('latitude', String(fields.latitude))
      .field('district', fields.district || 'Thiruvananthapuram');

    if (fields.aiDetectionToken) {
      req.field('aiDetectionToken', fields.aiDetectionToken);
    }

    return req.attach('photo', photoBuffer, {
      filename: 'issue.png',
      contentType: 'image/png',
    });
  }

  it('keeps Phase 1 detect-category stateless with zero orphaned files and avoids double YOLO inference', async () => {
    fs.mkdirSync(COMPLAINT_UPLOADS_DIR, { recursive: true });
    const filesBefore = new Set(fs.readdirSync(COMPLAINT_UPLOADS_DIR));

    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ predictedCategory: 'pothole', confidence: 0.92 }));
    };

    // Phase 1: detect category on abandoned photo -> zero disk files, zero DB records
    const detectRes = await detectCategory(tokenA, TINY_PNG_BUFFER);
    assert.equal(detectRes.status, 200);
    assert.equal(detectRes.body.predictedCategory, 'pothole');
    assert.equal(detectRes.body.confidence, 0.92);
    assert.equal(detectRes.body.detectionStatus, 'DETECTED');
    assert.ok(detectRes.body.detectionToken);
    assert.equal(aiCallCount, 1);

    const filesAfterDetect = new Set(fs.readdirSync(COMPLAINT_UPLOADS_DIR));
    assert.deepEqual([...filesAfterDetect], [...filesBefore]);
    assert.equal(await Complaint.countDocuments({}), 0);

    // Phase 2: submit with same photo + signed detectionToken -> AI_ACCEPTED without a 2nd YOLO call
    const acceptRes = await submitComplaint(tokenA, {
      description: 'Confirmed pothole on main road',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectRes.body.detectionToken,
    });
    assert.equal(acceptRes.status, 201);
    createdMediaUrls.push(acceptRes.body.complaint.beforeImageUrl);
    assert.equal(aiCallCount, 1, 'Expected Phase 2 to reuse Phase 1 detectionToken without calling YOLO again');
    assert.equal(acceptRes.body.complaint.aiVerificationStatus, 'AI_ACCEPTED');
    assert.equal(acceptRes.body.complaint.aiPredictedCategory, 'pothole');
    assert.equal(acceptRes.body.complaint.isCategoryConfirmed, true);

    // If photo is swapped while reusing old token, hash mismatch triggers fresh AI check
    const swappedRes = await submitComplaint(
      tokenB,
      {
        description: 'Different photo submitted with old token',
        category: 'pothole',
        longitude: 76.96,
        latitude: 8.52,
        aiDetectionToken: detectRes.body.detectionToken,
      },
      ALT_PNG_BUFFER
    );
    assert.equal(swappedRes.status, 201);
    createdMediaUrls.push(swappedRes.body.complaint.beforeImageUrl);
    assert.equal(aiCallCount, 2, 'Expected swapped image to invalidate old token and re-run YOLO');
  });

  it('records USER_OVERRIDDEN, MANUAL_NO_DETECTION, and MANUAL_AI_UNAVAILABLE accurately', async () => {
    assert.equal(
      resolveOverrideVerification({
        detection: { predictedCategory: 'pothole', confidence: 0.9, detectionStatus: 'DETECTED' },
        finalCategory: 'pothole',
      }).aiVerificationStatus,
      'AI_ACCEPTED'
    );
    assert.equal(
      resolveOverrideVerification({
        detection: { predictedCategory: 'pothole', confidence: 0.9, detectionStatus: 'DETECTED' },
        finalCategory: 'garbage',
      }).aiVerificationStatus,
      'USER_OVERRIDDEN'
    );

    // 1. USER_OVERRIDDEN: AI detects pothole, citizen switches to garbage -> routes to City Corporation
    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ predictedCategory: 'pothole', confidence: 0.87 }));
    };
    const detect1 = await detectCategory(tokenA, TINY_PNG_BUFFER);
    const overrideRes = await submitComplaint(tokenA, {
      description: 'Garbage bags dumped next to road',
      category: 'garbage',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detect1.body.detectionToken,
    });
    assert.equal(overrideRes.status, 201);
    createdMediaUrls.push(overrideRes.body.complaint.beforeImageUrl);
    assert.equal(overrideRes.body.complaint.userCategory, 'garbage');
    assert.equal(overrideRes.body.complaint.assignedDepartment, 'City Corporation');
    assert.equal(overrideRes.body.complaint.aiPredictedCategory, 'pothole');
    assert.equal(overrideRes.body.complaint.aiVerificationStatus, 'USER_OVERRIDDEN');
    assert.equal(overrideRes.body.complaint.isCategoryConfirmed, false);

    // 2. MANUAL_NO_DETECTION
    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ predictedCategory: null, confidence: 0 }));
    };
    const detect2 = await detectCategory(tokenA, TINY_PNG_BUFFER);
    assert.equal(detect2.body.detectionStatus, 'NO_DETECTION');
    assert.equal(detect2.body.predictedCategory, null);

    const noDetRes = await submitComplaint(tokenA, {
      description: 'Dark streetlight at junction',
      category: 'streetlight',
      longitude: 76.97,
      latitude: 8.53,
      aiDetectionToken: detect2.body.detectionToken,
    });
    assert.equal(noDetRes.status, 201);
    createdMediaUrls.push(noDetRes.body.complaint.beforeImageUrl);
    assert.equal(noDetRes.body.complaint.aiVerificationStatus, 'MANUAL_NO_DETECTION');
    assert.equal(noDetRes.body.complaint.assignedDepartment, 'KSEB');

    // 3. MANUAL_AI_UNAVAILABLE (Python service offline)
    const savedUrl = process.env.AI_SERVICE_URL;
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
    const detect3 = await detectCategory(tokenA, TINY_PNG_BUFFER);
    assert.equal(detect3.status, 200);
    assert.equal(detect3.body.detectionStatus, 'AI_UNAVAILABLE');
    assert.equal(detect3.body.predictedCategory, null);

    const offlineRes = await submitComplaint(tokenA, {
      description: 'Flooded street while AI is offline',
      category: 'flooding',
      longitude: 76.98,
      latitude: 8.54,
      aiDetectionToken: detect3.body.detectionToken,
    });
    process.env.AI_SERVICE_URL = savedUrl;
    assert.equal(offlineRes.status, 201);
    createdMediaUrls.push(offlineRes.body.complaint.beforeImageUrl);
    assert.equal(offlineRes.body.complaint.aiVerificationStatus, 'MANUAL_AI_UNAVAILABLE');
    assert.equal(offlineRes.body.complaint.assignedDepartment, 'City Corporation');
  });

  it('merges duplicates strictly under finalCategory, prevents same-user inflation, and respects boundaries', async () => {
    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ predictedCategory: 'pothole', confidence: 0.9 }));
    };

    const detectA = await detectCategory(tokenA);
    const first = await submitComplaint(tokenA, {
      description: 'Large pothole by bus bay',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectA.body.detectionToken,
    });
    assert.equal(first.status, 201);
    assert.equal(first.body.isDuplicateMerged, false);
    assert.equal(first.body.reportCount, 1);
    createdMediaUrls.push(first.body.complaint.beforeImageUrl);
    const initialSeverity = first.body.complaint.severityScore;

    // Citizen B overrides AI suggestion to garbage at same spot -> does NOT merge with pothole!
    const detectBOverride = await detectCategory(tokenB);
    const overrideSeparate = await submitComplaint(tokenB, {
      description: 'Garbage near bus bay',
      category: 'garbage',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectBOverride.body.detectionToken,
    });
    assert.equal(overrideSeparate.status, 201);
    assert.equal(overrideSeparate.body.isDuplicateMerged, false);
    assert.equal(overrideSeparate.body.complaint.aiVerificationStatus, 'USER_OVERRIDDEN');
    createdMediaUrls.push(overrideSeparate.body.complaint.beforeImageUrl);

    // Citizen B reports pothole ~20m away -> merges into Citizen A's pothole!
    const detectB = await detectCategory(tokenB);
    const merged = await submitComplaint(tokenB, {
      description: 'Same pothole blocking two-wheelers',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.50628,
      aiDetectionToken: detectB.body.detectionToken,
    });
    assert.equal(merged.status, 200);
    assert.equal(merged.body.isDuplicateMerged, true);
    assert.equal(merged.body.reportCount, 2);
    assert.equal(merged.body.complaint.id, first.body.complaint.id);
    assert.equal(merged.body.complaint.reporters.length, 2);
    createdMediaUrls.push(merged.body.complaint.reporters[1].imageUrl);
    assert.ok(merged.body.complaint.severityScore > initialSeverity);

    // Same user spam attempt does not increment reportCount
    const spamAttempt = await submitComplaint(tokenA, {
      description: 'Reporting again',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectA.body.detectionToken,
    });
    assert.equal(spamAttempt.status, 200);
    assert.equal(spamAttempt.body.reportCount, 2);

    // Outside radius -> separate complaint
    const outsideRadius = await submitComplaint(tokenA, {
      description: 'Different pothole 220m north',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5081,
      aiDetectionToken: detectA.body.detectionToken,
    });
    assert.equal(outsideRadius.status, 201);
    assert.equal(outsideRadius.body.isDuplicateMerged, false);
    createdMediaUrls.push(outsideRadius.body.complaint.beforeImageUrl);

    // Resolved ticket -> opens fresh ticket
    await Complaint.findByIdAndUpdate(first.body.complaint.id, {
      status: 'Resolved',
      resolvedAt: new Date(),
    });
    const afterResolved = await submitComplaint(tokenA, {
      description: 'Pothole reappeared after repairs',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectA.body.detectionToken,
    });
    assert.equal(afterResolved.status, 201);
    assert.equal(afterResolved.body.isDuplicateMerged, false);
    assert.notEqual(afterResolved.body.complaint.id, first.body.complaint.id);
    createdMediaUrls.push(afterResolved.body.complaint.beforeImageUrl);
  });

  it('applies urban density boost cleanly in severityScore', async () => {
    mockAiHandler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ predictedCategory: 'pothole', confidence: 0.9 }));
    };

    assert.equal(evaluateUrbanZone(76.9492, 8.5061).isUrbanArea, true);
    assert.equal(evaluateUrbanZone(77.5, 9.5).isUrbanArea, false);
    assert.ok(
      calculateSeverityScore({
        reportCount: 1,
        isUrbanArea: true,
        aiVerificationStatus: 'AI_ACCEPTED',
      }) >
        calculateSeverityScore({
          reportCount: 1,
          isUrbanArea: false,
          aiVerificationStatus: 'AI_ACCEPTED',
        })
    );

    const detectA = await detectCategory(tokenA);
    const urbanRes = await submitComplaint(tokenA, {
      description: 'Urban pothole in Thiruvananthapuram core',
      category: 'pothole',
      longitude: 76.9492,
      latitude: 8.5061,
      aiDetectionToken: detectA.body.detectionToken,
    });
    const ruralRes = await submitComplaint(tokenB, {
      description: 'Rural road pothole outside city zone',
      category: 'pothole',
      longitude: 77.5,
      latitude: 9.5,
      aiDetectionToken: detectA.body.detectionToken,
    });

    createdMediaUrls.push(urbanRes.body.complaint.beforeImageUrl);
    createdMediaUrls.push(ruralRes.body.complaint.beforeImageUrl);

    assert.equal(urbanRes.body.complaint.isUrbanArea, true);
    assert.equal(ruralRes.body.complaint.isUrbanArea, false);
    assert.ok(
      urbanRes.body.complaint.severityScore > ruralRes.body.complaint.severityScore
    );
  });
});
