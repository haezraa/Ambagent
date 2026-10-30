/**
 * dummy-project/src/utils.js
 * --------------------------
 * Collection of utility / helper functions used throughout DummyApp.
 *
 * Functions exported:
 *   processData(data)        — Transforms an array of raw records.
 *   formatResponse(results)  — Wraps results in a standard API envelope.
 *   sanitizeString(str)      — Strips dangerous HTML characters from a string.
 *   paginate(array, page, size) — Returns a paginated slice of an array.
 *   deepClone(obj)           — Returns a deep copy of a plain object.
 *
 * KNOWN BUG:
 *   processData() calls `.map()` on the `data` argument without first
 *   checking whether it is null / undefined. When called with no argument
 *   (or with `undefined`) this throws:
 *     TypeError: Cannot read properties of undefined (reading 'map')
 *   The faulty line is line 42 (marked below).
 */

// ── Internal constants ────────────────────────────────────────────────────────

/** Fields we want to keep from each raw record. */
const ALLOWED_FIELDS = ['id', 'name', 'email', 'createdAt', 'status'];

/** Default page size for paginate(). */
const DEFAULT_PAGE_SIZE = 20;

// ── Helper: pick selected keys from an object ─────────────────────────────────

/**
 * Returns a new object that contains only the keys listed in `keys`.
 *
 * @param {object}   obj  - Source object.
 * @param {string[]} keys - Keys to keep.
 * @returns {object}
 */
function pickFields(obj, keys) {
  return keys.reduce((acc, key) => {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      acc[key] = obj[key];
    }
    return acc;
  }, {});
}

// ── processData ───────────────────────────────────────────────────────────────

/**
 * Transforms an array of raw database records into sanitised API-ready objects.
 *
 * Steps:
 *  1. Filter out inactive records.
 *  2. Pick only the allowed fields.
 *  3. Uppercase the `status` field for display.
 *
 * @param {Array} data - Array of raw record objects from the database.
 * @returns {Array}    Transformed records.
 *
 * @throws {TypeError} If `data` is not an array (e.g. undefined / null).
 *                     BUG: no null-check before calling .map() — see line 42.
 */
export function processData(data) {
  // TODO(fix): Add null-check here: if (!Array.isArray(data)) return [];
  //            Without this guard, passing undefined causes a TypeError.

  // ⚠️  BUG IS ON THIS LINE (line 42) ⚠️
  return data.map((record) => {            // line 42 — TypeError when data is undefined
    const picked = pickFields(record, ALLOWED_FIELDS);
    if (picked.status) {
      picked.status = picked.status.toUpperCase();
    }
    return picked;
  }).filter((record) => record.status !== 'INACTIVE');
}

// ── formatResponse ────────────────────────────────────────────────────────────

/**
 * Wraps a results array in a standardised API response envelope.
 *
 * @param {Array} results - Processed records.
 * @returns {{ data: Array, count: number, timestamp: string }}
 */
export function formatResponse(results) {
  return {
    data     : results,
    count    : results.length,
    timestamp: new Date().toISOString(),
  };
}

// ── sanitizeString ────────────────────────────────────────────────────────────

/**
 * Replaces HTML special characters with their entity equivalents to prevent
 * XSS when the string is rendered in a browser context.
 *
 * @param {string} str - Raw input string.
 * @returns {string}   Sanitised string.
 */
export function sanitizeString(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#x27;');
}

// ── paginate ──────────────────────────────────────────────────────────────────

/**
 * Returns a paginated slice of an array.
 *
 * @param {Array}  array - Source array.
 * @param {number} page  - 1-indexed page number.
 * @param {number} [size=DEFAULT_PAGE_SIZE] - Number of items per page.
 * @returns {{ items: Array, page: number, totalPages: number, total: number }}
 */
export function paginate(array, page, size = DEFAULT_PAGE_SIZE) {
  const total      = array.length;
  const totalPages = Math.ceil(total / size);
  const safePage   = Math.max(1, Math.min(page, totalPages));
  const start      = (safePage - 1) * size;
  const items      = array.slice(start, start + size);

  return { items, page: safePage, totalPages, total };
}

// ── deepClone ─────────────────────────────────────────────────────────────────

/**
 * Returns a deep clone of a plain JSON-serialisable object.
 * Does NOT handle functions, Dates, Maps, Sets, or circular references.
 *
 * @param {object} obj - Object to clone.
 * @returns {object}   Deep copy.
 */
export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}
