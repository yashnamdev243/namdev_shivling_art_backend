const express = require("express");
const path = require("path");

const defineHeroSlide = require("./models/HeroSlide");
const { createHeroStorage } = require("./middleware/heroUpload");
const createHeroSlideController = require("./controllers/heroSlideController");
const createHeroSlideRoutes = require("./routes/heroSlideRoutes");

async function mountHeroSlider(
  app,
  {
    sequelize,
    requireAdmin,
    mediaDir,
    tempDir,
    mediaUrlPrefix = "/uploads/hero-slides",
    logger = console,
  }
) {
  const guards = Array.isArray(requireAdmin)
    ? requireAdmin
    : [requireAdmin];

  if (
    !sequelize ||
    !mediaDir ||
    guards.length === 0 ||
    guards.some((guard) => typeof guard !== "function")
  ) {
    throw new Error(
      "sequelize, requireAdmin and mediaDir are required"
    );
  }

  mediaDir = path.resolve(mediaDir);

  tempDir = path.resolve(
    tempDir || ".hero-upload-staging"
  );

  const relative = path.relative(mediaDir, tempDir);

  if (
    relative === "" ||
    (
      relative !== ".." &&
      !relative.startsWith(".." + path.sep) &&
      !path.isAbsolute(relative)
    )
  ) {
    throw new Error(
      "Hero tempDir must not be inside mediaDir"
    );
  }

  const HeroSlide = defineHeroSlide(sequelize);

  const storage = createHeroStorage({
    mediaDir,
    tempDir,
    logger,
  });

  await storage.ready();

  const controller = createHeroSlideController({
    HeroSlide,
    sequelize,
    storage,
    mediaUrlPrefix,
  });

  const { publicRouter, adminRouter } =
    createHeroSlideRoutes({
      controller,
      storage,
      logger,
    });

  app.use(
    mediaUrlPrefix,
    express.static(mediaDir, {
      dotfiles: "deny",
      index: false,
      redirect: false,
      fallthrough: false,
      maxAge: "1y",
      immutable: true,
      setHeaders: (res) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
      },
    })
  );

  app.use("/api/hero-slides", publicRouter);

  app.use(
    "/api/admin/hero-slides",
    ...guards,
    adminRouter
  );

  return HeroSlide;
}

module.exports = { mountHeroSlider };