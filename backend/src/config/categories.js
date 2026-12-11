/**
 * Central Category-to-Department Mapping Config.
 *
 * Adding, renaming, or reassigning a provisional complaint category only requires
 * updating CATEGORY_CONFIG here; schemas, auth scoping, and routing read from it.
 */
const CATEGORY_CONFIG = Object.freeze({
  pothole: Object.freeze({
    department: 'PWD',
    label: 'Pothole / Road Damage',
  }),
  garbage: Object.freeze({
    department: 'City Corporation',
    label: 'Garbage / Waste Accumulation',
  }),
  streetlight: Object.freeze({
    department: 'KSEB',
    label: 'Streetlight / Electrical Issue',
  }),
  flooding: Object.freeze({
    department: 'City Corporation',
    label: 'Flooding / Blocked Drainage',
  }),
});

const VALID_CATEGORIES = Object.freeze(Object.keys(CATEGORY_CONFIG));

const DEPARTMENT_CODES = Object.freeze([
  ...new Set(Object.values(CATEGORY_CONFIG).map((entry) => entry.department)),
]);

const CATEGORY_DEPARTMENT_MAP = Object.freeze(
  Object.fromEntries(
    Object.entries(CATEGORY_CONFIG).map(([category, entry]) => [category, entry.department])
  )
);

/**
 * Normalize a category string for case-insensitive lookup.
 */
function normalizeCategory(category) {
  return typeof category === 'string' ? category.trim().toLowerCase() : '';
}

/**
 * Return true if the category exists in the central mapping.
 */
function isValidCategory(category) {
  const key = normalizeCategory(category);
  return Object.prototype.hasOwnProperty.call(CATEGORY_CONFIG, key);
}

/**
 * Resolve the owning department code for a provisional complaint category.
 * Returns null if the category is unknown.
 */
function getDepartmentForCategory(category) {
  const key = normalizeCategory(category);
  return CATEGORY_CONFIG[key] ? CATEGORY_CONFIG[key].department : null;
}

/**
 * Return all provisional categories owned by a given department code.
 */
function getCategoriesForDepartment(departmentCode) {
  if (!departmentCode) return [];
  return VALID_CATEGORIES.filter(
    (category) => CATEGORY_CONFIG[category].department === departmentCode
  );
}

module.exports = {
  CATEGORY_CONFIG,
  CATEGORY_DEPARTMENT_MAP,
  VALID_CATEGORIES,
  DEPARTMENT_CODES,
  normalizeCategory,
  isValidCategory,
  getDepartmentForCategory,
  getCategoriesForDepartment,
};
