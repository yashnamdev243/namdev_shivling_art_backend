const { DataTypes } = require('sequelize');

module.exports = function defineHeroSlide(sequelize) {
  return sequelize.models.HeroSlide || sequelize.define('HeroSlide', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    mediaType: { type: DataTypes.ENUM('image', 'video'), allowNull: false },
    mediaFile: { type: DataTypes.STRING(200), allowNull: false },
    mediaMime: { type: DataTypes.STRING(80), allowNull: false },
    posterFile: { type: DataTypes.STRING(200), allowNull: true },
    title: { type: DataTypes.STRING(160), allowNull: true },
    productName: { type: DataTypes.STRING(160), allowNull: true },
    size: { type: DataTypes.STRING(80), allowNull: true },
    description: { type: DataTypes.TEXT, allowNull: true },
    altText: { type: DataTypes.STRING(250), allowNull: true },
    seoTitle: { type: DataTypes.STRING(160), allowNull: true },
    seoDescription: { type: DataTypes.STRING(320), allowNull: true },
    keywords: { type: DataTypes.JSON, allowNull: true },
    buttonText: { type: DataTypes.STRING(60), allowNull: true },
    buttonLink: { type: DataTypes.STRING(500), allowNull: true },
    displayOrder: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    durationMs: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 5000 },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, {
    tableName: 'hero_slides',
    timestamps: true,
    indexes: [{ name: 'hero_slides_public_order', fields: ['isActive', 'displayOrder', 'id'] }],
  });
};
