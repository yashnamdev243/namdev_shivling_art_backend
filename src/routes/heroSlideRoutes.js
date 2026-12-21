const express = require('express');

const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

module.exports = function createHeroSlideRoutes({ controller, storage, logger = console }) {
  const publicRouter = express.Router();
  const adminRouter = express.Router();

  publicRouter.get('/', wrap(controller.listPublic));

  adminRouter.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  adminRouter.use(express.json({ limit: '64kb' }));
  adminRouter.get('/', wrap(controller.listAdmin));
  adminRouter.get('/:id', wrap(controller.getAdmin));
  adminRouter.post('/', storage.upload, wrap(controller.create));
  adminRouter.patch('/:id', storage.upload, wrap(controller.update));
  adminRouter.delete('/:id', wrap(controller.destroy));

  const errorHandler = async (err, req, res, next) => {
    await storage.cleanTemp(req);
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) logger.error('Hero slide API error', err);
    res.status(status).json({ success: false, message: status === 500 ? 'Unable to process hero slide' : err.message });
  };
  publicRouter.use(errorHandler);
  adminRouter.use(errorHandler);

  return { publicRouter, adminRouter };
};
