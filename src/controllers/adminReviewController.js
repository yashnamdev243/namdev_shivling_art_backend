const { Op } = require("sequelize");
const { Review, User, Product, ActivityLog } = require("../models");

const VALID_STATUSES = ["pending", "approved", "rejected"];

exports.list = async (req, res) => {
  try {
    const {
      status = "",
      search = "",
      rating = "",
      featured = "",
      startDate = "",
      endDate = "",
      page = 1,
      limit = 20,
    } = req.query;

    const where = {};
    if (status && VALID_STATUSES.includes(String(status))) {
      where.status = String(status);
    }

    const numericRating = Number(rating);
    if (Number.isInteger(numericRating) && numericRating >= 1 && numericRating <= 5) {
      where.rating = numericRating;
    }

    if (featured === "true" || featured === "1") {
      where.is_featured = true;
    } else if (featured === "false" || featured === "0") {
      where.is_featured = false;
    }

    if (startDate || endDate) {
      const range = {};
      if (startDate) {
        const start = new Date(startDate);
        if (!Number.isNaN(start.getTime())) {
          start.setHours(0, 0, 0, 0);
          range[Op.gte] = start;
        }
      }
      if (endDate) {
        const end = new Date(endDate);
        if (!Number.isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          range[Op.lte] = end;
        }
      }
      if (Object.keys(range).length) where.createdAt = range;
    }

    const trimmedSearch = String(search || "").trim();
    if (trimmedSearch) {
      const pattern = `%${trimmedSearch}%`;
      where[Op.or] = [
        { "$user.name$": { [Op.like]: pattern } },
        { "$user.email$": { [Op.like]: pattern } },
        { "$product.name$": { [Op.like]: pattern } },
      ];
    }

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);

    const result = await Review.findAndCountAll({
      where,
      include: [
        {
          model: User,
          as: "user",
          attributes: ["id", "name", "email", "avatar", "city"],
        },
        {
          model: Product,
          as: "product",
          attributes: ["id", "name", "image", "slug"],
        },
      ],
      order: [["createdAt", "DESC"]],
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit,
      subQuery: false,
      distinct: true,
    });

    return res.json({
      success: true,
      reviews: result.rows,
      total: result.count,
      page: safePage,
      totalPages: Math.ceil(result.count / safeLimit),
    });
  } catch (error) {
    console.error("ADMIN REVIEWS:", error);
    return res.status(500).json({ success: false, message: "Unable to load reviews." });
  }
};

exports.getOne = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid review ID." });
    }

    const review = await Review.findByPk(id, {
      include: [
        { model: User, as: "user", attributes: ["id", "name", "email", "avatar", "city"] },
        { model: Product, as: "product", attributes: ["id", "name", "image", "slug"] },
      ],
    });
    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }

    return res.json({ success: true, review });
  } catch (error) {
    console.error("ADMIN REVIEW DETAIL:", error);
    return res.status(500).json({ success: false, message: "Unable to load review." });
  }
};

exports.updateStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid review ID." });
    }

    const review = await Review.findByPk(id);
    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }

    const status = String(req.body.status || "");
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status." });
    }

    const updates = { status };
    // Only approved reviews may remain featured.
    if (status !== "approved" && review.is_featured) {
      updates.is_featured = false;
    }

    await review.update(updates);

    try {
      await ActivityLog.create({
        product_id: review.product_id,
        action: `ADMIN_REVIEW_${status.toUpperCase()}`,
        metadata: { reviewId: review.id, adminEmail: req.admin?.email || null },
        ip_address: req.ip,
        user_agent: req.get("user-agent") || null,
      });
    } catch (e) {
      console.error("Admin review status activity:", e.message);
    }

    const fresh = await Review.findByPk(review.id, {
      include: [
        { model: User, as: "user", attributes: ["id", "name", "avatar", "city"] },
        { model: Product, as: "product", attributes: ["id", "name", "image", "slug"] },
      ],
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`product:${review.product_id}`).emit("product:review:updated", fresh);
      io.emit("review:updated", fresh);
    }

    return res.json({ success: true, message: `Review ${status}.`, review: fresh });
  } catch (error) {
    console.error("ADMIN REVIEW STATUS:", error);
    return res.status(500).json({ success: false, message: "Unable to update review." });
  }
};

exports.approve = (req, res) => {
  req.body = { ...(req.body || {}), status: "approved" };
  return exports.updateStatus(req, res);
};

exports.reject = (req, res) => {
  req.body = { ...(req.body || {}), status: "rejected" };
  return exports.updateStatus(req, res);
};

exports.feature = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid review ID." });
    }

    const review = await Review.findByPk(id);
    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }
    if (review.status !== "approved") {
      return res.status(400).json({
        success: false,
        message: "Only approved reviews can be featured.",
      });
    }

    const nextFeatured =
      typeof req.body?.is_featured === "boolean"
        ? req.body.is_featured
        : !review.is_featured;

    await review.update({ is_featured: nextFeatured });

    const fresh = await Review.findByPk(review.id, {
      include: [
        { model: User, as: "user", attributes: ["id", "name", "avatar", "city"] },
        { model: Product, as: "product", attributes: ["id", "name", "image", "slug"] },
      ],
    });

    const io = req.app.get("io");
    if (io) {
      io.to(`product:${review.product_id}`).emit("product:review:updated", fresh);
      io.emit("review:updated", fresh);
    }

    return res.json({
      success: true,
      message: nextFeatured
        ? "Review added to testimonials."
        : "Review removed from testimonials.",
      is_featured: nextFeatured,
      review: fresh,
    });
  } catch (error) {
    console.error("ADMIN REVIEW FEATURE:", error);
    return res.status(500).json({ success: false, message: "Unable to update featured status." });
  }
};

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid review ID." });
    }

    const review = await Review.findByPk(id);
    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }

    const productId = review.product_id;
    await review.destroy();

    const io = req.app.get("io");
    if (io) {
      io.to(`product:${productId}`).emit("product:review:deleted", review.id);
      io.emit("review:updated", { id: review.id, deleted: true });
    }

    return res.json({ success: true, message: "Review deleted." });
  } catch (error) {
    console.error("ADMIN REVIEW DELETE:", error);
    return res.status(500).json({ success: false, message: "Unable to delete review." });
  }
};
