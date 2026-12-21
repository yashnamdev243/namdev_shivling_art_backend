const { HttpError, validateBody, integer } = require('../utils/validation');
const { Op } = require('sequelize');

module.exports = function createHeroSlideController({ HeroSlide, sequelize, storage, mediaUrlPrefix }) {
  const order = [['displayOrder', 'ASC'], ['id', 'ASC']];
  const getId = req => integer(req.params.id, 'id', 1, 4294967295);

  const format = (record, admin = false) => {
    const row = record.get({ plain: true });
    const result = {
      id: row.id,
      mediaType: row.mediaType,
      mediaMime: row.mediaMime,
      mediaUrl: mediaUrlPrefix + '/' + encodeURIComponent(row.mediaFile),
      posterUrl: row.posterFile ? mediaUrlPrefix + '/' + encodeURIComponent(row.posterFile) : null,
      title: row.title ?? null,
      productName: row.productName ?? null,
      size: row.size ?? null,
      description: row.description ?? null,
      altText: admin ? (row.altText ?? null) : (row.altText || row.productName || row.title || ''),
      seoTitle: row.seoTitle ?? null,
      seoDescription: row.seoDescription ?? null,
      keywords: row.keywords || [],
      buttonText: row.buttonText ?? null,
      buttonLink: row.buttonLink ?? null,
      displayOrder: row.displayOrder,
      durationMs: row.durationMs,
    };
    if (admin) {
      result.isActive = row.isActive;
      result.createdAt = row.createdAt;
      result.updatedAt = row.updatedAt;
    }
    return result;
  };

  async function listPublic(req, res) {
    const records = await HeroSlide.findAll({ where: { isActive: true }, order, limit: 20 });
    res.set('Cache-Control', 'no-cache');
    res.json({ success: true, data: records.map(row => format(row)) });
  }

  async function listAdmin(req, res) {
    const page = integer(req.query.page ?? 1, 'page', 1, 100000);
    const limit = integer(req.query.limit ?? 20, 'limit', 1, 100);
    const where = {};
    if (req.query.isActive !== undefined) {
      const { boolean } = require('../utils/validation');
      where.isActive = boolean(req.query.isActive, 'isActive');
    }
    if (req.query.search !== undefined) {
      if (typeof req.query.search !== 'string' || req.query.search.length > 100) {
        throw new HttpError(400, 'search must be a string of at most 100 characters');
      }
      const value = req.query.search.trim();
      if (value) {
        where[Op.or] = ['title', 'productName'].map(field => ({ [field]: { [Op.like]: '%' + value + '%' } }));
      }
    }
    const { count, rows } = await HeroSlide.findAndCountAll({
      where, order, limit, offset: (page - 1) * limit,
    });
    res.json({ success: true, data: rows.map(row => format(row, true)),
      pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) } });
  }

  async function getAdmin(req, res) {
    const row = await HeroSlide.findByPk(getId(req));
    if (!row) throw new HttpError(404, 'Hero slide not found');
    res.json({ success: true, data: format(row, true) });
  }

  async function create(req, res) {
    const promoted = [];
    let committed = false;
    try {
      const { values } = validateBody(req.body, { create: true });
      const media = await storage.inspect(req.files?.media?.[0]);
      const poster = await storage.inspect(req.files?.poster?.[0], true);
      if (!media) throw new HttpError(400, 'Media file is required');
      if (poster && media.type !== 'video') throw new HttpError(400, 'Poster is only for video slides');
      const label = values.productName || values.title || 'narmadeshwar-shivling';
      const mediaFile = await storage.promote(media, label);
      promoted.push(mediaFile);
      const posterFile = poster ? await storage.promote(poster, label + '-poster') : null;
      if (posterFile) promoted.push(posterFile);
      const row = await HeroSlide.create({
        ...values, mediaFile, posterFile, mediaType: media.type, mediaMime: media.mime,
      });
      committed = true;
      res.status(201).json({ success: true, message: 'Hero slide created', data: format(row, true) });
    } finally {
      if (!committed) await Promise.all(promoted.map(storage.remove));
      await storage.cleanTemp(req);
    }
  }

  async function update(req, res) {
    const promoted = [], obsolete = [];
    let committed = false;
    try {
      const id = getId(req);
      const { values, removePoster } = validateBody(req.body);
      const media = await storage.inspect(req.files?.media?.[0]);
      const poster = await storage.inspect(req.files?.poster?.[0], true);
      if (poster && removePoster) throw new HttpError(400, 'Use either poster or removePoster, not both');
      if (!media && !poster && !removePoster && Object.keys(values).length === 0) {
        throw new HttpError(400, 'No changes supplied');
      }
      const row = await sequelize.transaction(async transaction => {
        const record = await HeroSlide.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
        if (!record) throw new HttpError(404, 'Hero slide not found');
        const type = media?.type || record.mediaType;
        if (poster && type !== 'video') throw new HttpError(400, 'Poster is only for video slides');
        const label = values.productName || values.title || record.productName || record.title || 'narmadeshwar-shivling';

        if (media) {
          values.mediaFile = await storage.promote(media, label);
          promoted.push(values.mediaFile);
          values.mediaType = media.type;
          values.mediaMime = media.mime;
          obsolete.push(record.mediaFile);
        }
        if (poster) {
          values.posterFile = await storage.promote(poster, label + '-poster');
          promoted.push(values.posterFile);
          obsolete.push(record.posterFile);
        } else if (removePoster || media) {
          // New media needs a new poster; never retain an unrelated preview.
          values.posterFile = null;
          obsolete.push(record.posterFile);
        }
        await record.update(values, { transaction });
        return record;
      });
      committed = true;
      await Promise.all(obsolete.map(storage.remove));
      res.json({ success: true, message: 'Hero slide updated', data: format(row, true) });
    } finally {
      if (!committed) await Promise.all(promoted.map(storage.remove));
      await storage.cleanTemp(req);
    }
  }

  async function destroy(req, res) {
    const id = getId(req);
    const files = await sequelize.transaction(async transaction => {
      const record = await HeroSlide.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!record) throw new HttpError(404, 'Hero slide not found');
      const files = [record.mediaFile, record.posterFile];
      await record.destroy({ transaction });
      return files;
    });
    await Promise.all(files.map(storage.remove));
    res.json({ success: true, message: 'Hero slide deleted' });
  }

  return { listPublic, listAdmin, getAdmin, create, update, destroy };
};
