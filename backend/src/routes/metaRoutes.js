const express = require('express');
const {
  CATEGORY_CONFIG,
  CATEGORY_DEPARTMENT_MAP,
  VALID_CATEGORIES,
  DEPARTMENT_CODES,
} = require('../config/categories');

const router = express.Router();

/**
 * Expose central provisional category-to-department mapping for client dropdowns.
 */
router.get('/categories', (_req, res) => {
  res.status(200).json({
    categories: VALID_CATEGORIES.map((key) => ({
      key,
      label: CATEGORY_CONFIG[key].label,
      department: CATEGORY_CONFIG[key].department,
    })),
    categoryDepartmentMap: CATEGORY_DEPARTMENT_MAP,
    departments: DEPARTMENT_CODES,
  });
});

module.exports = router;
