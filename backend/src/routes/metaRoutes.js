const express = require('express');
const { getCategories } = require('../controllers/categoryController');

const router = express.Router();

/**
 * Expose central provisional category-to-department mapping for client dropdowns.
 */
router.get('/categories', getCategories);

module.exports = router;
