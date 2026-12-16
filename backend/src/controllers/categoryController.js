const {
  CATEGORY_CONFIG,
  CATEGORY_DEPARTMENT_MAP,
  VALID_CATEGORIES,
  DEPARTMENT_CODES,
} = require('../config/categories');

/**
 * GET /api/categories (and /api/meta/categories)
 * Return provisional categories and department mappings from the central config.
 */
function getCategories(_req, res) {
  res.status(200).json({
    categories: VALID_CATEGORIES.map((key) => ({
      key,
      label: CATEGORY_CONFIG[key].label,
      department: CATEGORY_CONFIG[key].department,
    })),
    categoryDepartmentMap: CATEGORY_DEPARTMENT_MAP,
    departments: DEPARTMENT_CODES,
  });
}

module.exports = {
  getCategories,
};
