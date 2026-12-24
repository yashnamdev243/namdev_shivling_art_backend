const router = require("express").Router();
const c = require("../controllers/reviewController");
const { requireUser } = require("../middleware/auth");
const { actionLimiter } = require("../middleware/rateLimiter");

router.get("/featured", c.testimonials);
router.get("/testimonials", c.testimonials);
router.get("/product/:productId", c.listByProduct);
router.get("/product/:productId/me", requireUser, c.getMine);
router.post("/product/:productId", requireUser, actionLimiter, c.create);
router.patch("/:reviewId", requireUser, actionLimiter, c.update);

module.exports = router;
