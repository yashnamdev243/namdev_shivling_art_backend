class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const optionalText = {
  title: 160,
  productName: 160,
  size: 80,
  description: 2000,
  altText: 250,
  seoTitle: 160,
  seoDescription: 320,
  buttonText: 60,
  buttonLink: 500,
};
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function integer(value, field, min, max) {
  if (!(typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))) {
    throw new HttpError(400, field + ' must be an integer');
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new HttpError(400, field + ' must be between ' + min + ' and ' + max);
  }
  return n;
}

function boolean(value, field) {
  if ([true, 'true', '1', 1].includes(value)) return true;
  if ([false, 'false', '0', 0].includes(value)) return false;
  throw new HttpError(400, field + ' must be true or false');
}

function keywords(value) {
  if (value == null || value === '') return [];
  let list = value;
  if (typeof value === 'string') {
    if (value.trim().startsWith('[')) {
      try { list = JSON.parse(value); }
      catch { throw new HttpError(400, 'Invalid keywords JSON'); }
    } else list = value.split(',');
  }
  if (!Array.isArray(list) || list.length > 15 ||
      list.some(item => typeof item !== 'string' || item.trim().length > 80)) {
    throw new HttpError(400, 'keywords must contain up to 15 text items (80 characters each)');
  }
  return [...new Map(list.map(item => item.trim()).filter(Boolean)
    .map(item => [item.toLowerCase(), item])).values()];
}

function validateBody(body = {}, { create = false } = {}) {
  if (!body || Array.isArray(body) || typeof body !== 'object') {
    throw new HttpError(400, 'Invalid request body');
  }
  const allowed = new Set([...Object.keys(optionalText), 'keywords', 'displayOrder',
    'durationMs', 'isActive', 'removePoster']);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new HttpError(400, 'Unsupported field: ' + key);
  }

  const values = {};
  for (const [key, max] of Object.entries(optionalText)) {
    if (!has(body, key)) continue;
    const raw = body[key];
    if (raw === null || raw === '') { values[key] = null; continue; }
    if (typeof raw !== 'string' || raw.trim().length > max) {
      throw new HttpError(400, key + ' must contain at most ' + max + ' characters');
    }
    values[key] = raw.trim() || null;
  }
  // Internal route only; prevent javascript:, protocol-relative and backslash URLs.
  if (values.buttonLink && (!/^\/(?!\/)/.test(values.buttonLink) || /[\\\s\x00-\x1f\x7f]/.test(values.buttonLink))) {
    throw new HttpError(400, 'buttonLink must be an internal path, e.g. /products');
  }
  if (has(body, 'keywords')) values.keywords = keywords(body.keywords);
  if (has(body, 'displayOrder')) values.displayOrder = integer(body.displayOrder, 'displayOrder', 0, 1000000);
  if (has(body, 'durationMs')) values.durationMs = integer(body.durationMs, 'durationMs', 3000, 30000);
  if (has(body, 'isActive')) values.isActive = boolean(body.isActive, 'isActive');
  const removePoster = has(body, 'removePoster') ? boolean(body.removePoster, 'removePoster') : false;
  if (create && removePoster) throw new HttpError(400, 'removePoster is only for updates');
  return { values, removePoster };
}

module.exports = { HttpError, integer, boolean, validateBody, has };
