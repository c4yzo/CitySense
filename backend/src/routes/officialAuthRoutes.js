const express = require('express');
const officialAuth = require('../middleware/officialAuth');
const { login, me } = require('../controllers/officialAuthController');

const router = express.Router();

// Isolated official auth: login and session verification only (no public registration).
router.post('/login', login);
router.get('/me', officialAuth, me);

module.exports = router;
