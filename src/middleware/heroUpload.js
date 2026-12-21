const multer = require('multer');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { HttpError } = require('../utils/validation');

const MB = 1024 * 1024;
const IMAGE_LIMIT = 8 * MB;
const VIDEO_LIMIT = 35 * MB;
// Detect actual type from its bytes; do not trust name or client MIME.
const imageTypes = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]);
const videoTypes = new Map([['video/mp4', 'mp4'], ['video/webm', 'webm']]);

function createHeroStorage({ mediaDir, tempDir, logger = console }) {
  const ready = async () => {
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.mkdir(tempDir, { recursive: true });
    await fs.access(mediaDir, require('node:fs').constants.W_OK);
    await fs.access(tempDir, require('node:fs').constants.W_OK);
  };

  const multerUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, req.heroTempDir),
      filename: (req, file, cb) => cb(null, randomUUID()),
    }),
    limits: { files: 2, fields: 25, parts: 28, fileSize: VIDEO_LIMIT, fieldSize: 16 * 1024 },
  }).fields([{ name: 'media', maxCount: 1 }, { name: 'poster', maxCount: 1 }]);

  async function cleanTemp(req) {
    if (!req.heroTempDir) return;
    try { await fs.rm(req.heroTempDir, { recursive: true, force: true }); }
    catch (err) { logger.error('Hero staging cleanup failed', err); }
  }

  async function upload(req, res, next) {
    if (!req.is('multipart/form-data')) return next();
    try {
      req.heroTempDir = await fs.mkdtemp(path.join(tempDir, 'hero-'));
      multerUpload(req, res, async err => {
        if (!err) return next();
        await cleanTemp(req);
        if (err instanceof multer.MulterError) {
          return next(new HttpError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
            err.code === 'LIMIT_FILE_SIZE' ? 'Media exceeds 35 MB' : 'Invalid upload: ' + err.code));
        }
        if (err.message === 'Unexpected end of form' || err.message === 'Multipart: Boundary not found') {
          return next(new HttpError(400, 'Invalid multipart request'));
        }
        return next(err);
      });
    } catch (err) { next(err); }
  }

  async function inspect(file, posterOnly = false) {
    if (!file) return null;
    const { fileTypeFromFile } = await import('file-type');
    let result;
    try { result = await fileTypeFromFile(file.path); }
    catch { throw new HttpError(415, 'Invalid or damaged media file'); }
    const mime = result?.mime;
    const type = imageTypes.has(mime) ? 'image' : videoTypes.has(mime) ? 'video' : null;
    if (!type || (posterOnly && type !== 'image')) {
      throw new HttpError(415, posterOnly ? 'Poster must be JPG, PNG or WebP'
        : 'Supported media: JPG, PNG, WebP, MP4 and WebM');
    }
    if (file.size <= 0 || file.size > (type === 'image' ? IMAGE_LIMIT : VIDEO_LIMIT)) {
      throw new HttpError(413, type === 'image' ? 'Image exceeds 8 MB' : 'Video exceeds 35 MB');
    }
    const ext = type === 'image' ? imageTypes.get(mime) : videoTypes.get(mime);
    return { file, type, mime, ext };
  }

  async function promote(inspected, label = '') {
    const slug = String(label).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 65) || 'hero-slide';
    const filename = slug + '-' + randomUUID() + '.' + inspected.ext;
    const target = path.join(mediaDir, filename);
    // A fresh UUID prevents collision; copy handles separate temp/media volumes.
    try { await fs.copyFile(inspected.file.path, target, require('node:fs').constants.COPYFILE_EXCL); }
    catch (err) {
      if (err.code !== 'EEXIST') await remove(filename);
      throw err;
    }
    return filename;
  }

  async function remove(filename) {
    if (!filename) return;
    // Never remove paths outside the feature's upload folder.
    if (!/^[a-z0-9-]+\.(jpg|png|webp|mp4|webm)$/.test(filename)) {
      logger.error('Refusing to delete invalid hero filename');
      return;
    }
    try { await fs.unlink(path.join(mediaDir, filename)); }
    catch (err) { if (err.code !== 'ENOENT') logger.error('Hero media cleanup failed', err); }
  }
  return { ready, upload, inspect, promote, remove, cleanTemp };
}

module.exports = { createHeroStorage };
