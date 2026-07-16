// routes/reviews.js - Product review CRUD with moderation & helpful votes
const express = require('express');
const mongoose = require('mongoose');

const Review   = require('../models/Review');
const Product  = require('../models/Product');
const Order    = require('../models/Order');
const authenticate   = require('../middleware/authenticate');
const optionalAuth   = require('../middleware/optionalAuth');

const router = express.Router({ mergeParams: true });
// This router is mounted at /products/:productId/reviews
// mergeParams lets us access req.params.productId

// ════════════════════════════════════════════════════════════════════════════════
// HELPERS
// ════════════════════════════════════════════════════════════════════════════════

/** Validate MongoDB ObjectId and return 400 if invalid */
function validateObjectId(id, label, res) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({ message: `Invalid ${label}.` });
    return false;
  }
  return true;
}

/** Strip admin-only fields from a review before returning to public consumers */
function sanitizeReview(review, isAdmin = false) {
  const obj = review.toObject ? review.toObject() : { ...review };
  if (!isAdmin) {
    delete obj.rejectionReason;
    delete obj.reportedBy;
    delete obj.reportCount;
  }
  return obj;
}

// ════════════════════════════════════════════════════════════════════════════════
// GET /products/:productId/reviews
// Public — list approved reviews with pagination, sorting & filtering
// ════════════════════════════════════════════════════════════════════════════════
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { productId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;

    const {
      rating,                    // filter: 1-5
      verified,                  // filter: 'true' | 'false'
      sortBy  = 'createdAt',     // createdAt | rating | helpfulCount
      order   = 'desc',
      page    = 1,
      limit   = 10,
    } = req.query;

    const filter = { productId, status: 'approved' };

    if (rating) {
      const r = Number(rating);
      if (r >= 1 && r <= 5) filter.rating = r;
    }
    if (verified === 'true')  filter.isVerifiedPurchase = true;
    if (verified === 'false') filter.isVerifiedPurchase = false;

    const parsedPage  = Math.max(1, Number(page));
    const parsedLimit = Math.min(50, Math.max(1, Number(limit)));
    const skip        = (parsedPage - 1) * parsedLimit;
    const sortOrder   = order === 'asc' ? 1 : -1;

    // helpfulCount is a virtual — sort by helpfulVotes array length via aggregation
    let reviews, total;

    if (sortBy === 'helpfulCount') {
      const pipeline = [
        { $match: filter },
        { $addFields: { helpfulCount: { $size: '$helpfulVotes' } } },
        { $sort: { helpfulCount: sortOrder, createdAt: -1 } },
        { $facet: {
            data:  [{ $skip: skip }, { $limit: parsedLimit }],
            total: [{ $count: 'count' }],
          },
        },
      ];
      const [agg] = await Review.aggregate(pipeline);
      reviews = agg.data;
      total   = agg.total[0]?.count ?? 0;
    } else {
      const ALLOWED_SORTS = ['createdAt', 'rating', 'updatedAt'];
      const sortField = ALLOWED_SORTS.includes(sortBy) ? sortBy : 'createdAt';
      [reviews, total] = await Promise.all([
        Review.find(filter)
          .sort({ [sortField]: sortOrder })
          .skip(skip)
          .limit(parsedLimit)
          .select('-reportedBy -rejectionReason -reportCount')
          .lean(),
        Review.countDocuments(filter),
      ]);
    }

    // Product rating stats
    const stats = await Review.getProductStats(new mongoose.Types.ObjectId(productId));

    return res.json({
      data: reviews,
      total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.ceil(total / parsedLimit),
      stats,
    });
  } catch (err) {
    console.error('GET /reviews error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// GET /products/:productId/reviews/stats
// Public — only rating statistics (no review text)
// ════════════════════════════════════════════════════════════════════════════════
router.get('/stats', async (req, res) => {
  try {
    const { productId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;

    const product = await Product.exists({ _id: productId });
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const stats = await Review.getProductStats(new mongoose.Types.ObjectId(productId));
    return res.json(stats);
  } catch (err) {
    console.error('GET /reviews/stats error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// GET /products/:productId/reviews/my
// Auth required — returns the logged-in user's own review for this product
// ════════════════════════════════════════════════════════════════════════════════
router.get('/my', authenticate, async (req, res) => {
  try {
    const { productId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;

    const review = await Review.findOne({ productId, userId: req.user.id });
    if (!review) return res.status(404).json({ message: 'You have not reviewed this product yet.' });

    return res.json(sanitizeReview(review));
  } catch (err) {
    console.error('GET /reviews/my error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// GET /products/:productId/reviews/:reviewId
// Public — single review by ID
// ════════════════════════════════════════════════════════════════════════════════
router.get('/:reviewId', optionalAuth, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const review = await Review.findOne({ _id: reviewId, productId });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    // Non-admins can only see approved reviews (unless it's their own)
    const isOwner = req.user && req.user.id === review.userId?.toString();
    if (review.status !== 'approved' && !isOwner) {
      return res.status(404).json({ message: 'Review not found.' });
    }

    return res.json(sanitizeReview(review, false));
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// POST /products/:productId/reviews
// Auth required — create a review; checks for verified purchase automatically
// ════════════════════════════════════════════════════════════════════════════════
router.post('/', authenticate, async (req, res) => {
  try {
    const { productId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;

    const { rating, title, body, orderId } = req.body;

    // ── Validate input ──────────────────────────────────────────────────────
    if (rating === undefined || rating === null) {
      return res.status(400).json({ message: 'Rating is required.' });
    }
    const parsedRating = Number(rating);
    if (isNaN(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return res.status(400).json({ message: 'Rating must be a number between 1 and 5.' });
    }
    if (!body || typeof body !== 'string' || body.trim().length < 10) {
      return res.status(400).json({ message: 'Review body must be at least 10 characters.' });
    }
    if (body.trim().length > 2000) {
      return res.status(400).json({ message: 'Review body cannot exceed 2000 characters.' });
    }

    // ── Product must exist ──────────────────────────────────────────────────
    const product = await Product.findById(productId).select('name').lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    // ── One review per user per product ────────────────────────────────────
    const existing = await Review.findOne({ productId, userId: req.user.id });
    if (existing) {
      return res.status(409).json({
        message: 'You have already reviewed this product. Use PUT to update your review.',
        reviewId: existing._id,
      });
    }

    // ── Verified purchase check ─────────────────────────────────────────────
    let isVerifiedPurchase = false;
    let resolvedOrderId    = null;

    if (orderId) {
      if (!validateObjectId(orderId, 'orderId', res)) return;
      const order = await Order.findOne({
        _id: orderId,
        userId: req.user.id,
        'items.productId': productId,
        status: 'Delivered',
      }).select('_id').lean();
      if (order) {
        isVerifiedPurchase = true;
        resolvedOrderId    = order._id;
      }
    } else {
      // Auto-detect: check if user has any delivered order containing this product
      const deliveredOrder = await Order.findOne({
        userId: req.user.id,
        'items.productId': productId,
        status: 'Delivered',
      }).select('_id').lean();
      if (deliveredOrder) {
        isVerifiedPurchase = true;
        resolvedOrderId    = deliveredOrder._id;
      }
    }

    // ── Create review ───────────────────────────────────────────────────────
    const review = await Review.create({
      productId,
      userId:             req.user.id,
      authorName:         req.user.name || req.user.email || 'Anonymous',
      orderId:            resolvedOrderId,
      isVerifiedPurchase,
      rating:             parsedRating,
      title:              title ? title.trim().slice(0, 120) : '',
      body:               body.trim(),
      status:             'pending', // goes to moderation first
    });

    return res.status(201).json({
      ...sanitizeReview(review),
      message: 'Review submitted and is awaiting moderation.',
    });
  } catch (err) {
    console.error('POST /reviews error:', err);
    if (err.code === 11000) {
      return res.status(409).json({ message: 'You have already reviewed this product.' });
    }
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// PUT /products/:productId/reviews/:reviewId
// Auth required — owner can update their own review (resets to pending)
// ════════════════════════════════════════════════════════════════════════════════
router.put('/:reviewId', authenticate, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const review = await Review.findOne({ _id: reviewId, productId });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    // Only the owner can edit
    if (review.userId?.toString() !== req.user.id) {
      return res.status(403).json({ message: 'You can only edit your own reviews.' });
    }

    // Cannot edit a rejected review — must delete and re-submit
    if (review.status === 'rejected') {
      return res.status(400).json({
        message: 'Rejected reviews cannot be edited. Please delete it and submit a new one.',
      });
    }

    const { rating, title, body } = req.body;

    if (rating !== undefined) {
      const parsedRating = Number(rating);
      if (isNaN(parsedRating) || parsedRating < 1 || parsedRating > 5) {
        return res.status(400).json({ message: 'Rating must be between 1 and 5.' });
      }
      review.rating = parsedRating;
    }
    if (title !== undefined) review.title = title.trim().slice(0, 120);
    if (body  !== undefined) {
      if (body.trim().length < 10) {
        return res.status(400).json({ message: 'Review body must be at least 10 characters.' });
      }
      review.body = body.trim().slice(0, 2000);
    }

    // Any edit resets to pending for re-moderation
    review.status = 'pending';

    await review.save();

    return res.json({
      ...sanitizeReview(review),
      message: 'Review updated and sent back for moderation.',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// DELETE /products/:productId/reviews/:reviewId
// Auth required — owner can delete their own review
// ════════════════════════════════════════════════════════════════════════════════
router.delete('/:reviewId', authenticate, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const review = await Review.findOne({ _id: reviewId, productId });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    if (review.userId?.toString() !== req.user.id) {
      return res.status(403).json({ message: 'You can only delete your own reviews.' });
    }

    await review.deleteOne();
    return res.json({ message: 'Review deleted successfully.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// POST /products/:productId/reviews/:reviewId/helpful
// Auth required — toggle helpful vote on a review
// ════════════════════════════════════════════════════════════════════════════════
router.post('/:reviewId/helpful', authenticate, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const review = await Review.findOne({ _id: reviewId, productId, status: 'approved' });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    // Cannot vote on your own review
    if (review.userId?.toString() === req.user.id) {
      return res.status(400).json({ message: 'You cannot vote on your own review.' });
    }

    const userId = new mongoose.Types.ObjectId(req.user.id);
    const existingVoteIdx = review.helpfulVotes.findIndex(
      v => v.userId.toString() === req.user.id
    );

    let voted;
    if (existingVoteIdx !== -1) {
      // Toggle OFF
      review.helpfulVotes.splice(existingVoteIdx, 1);
      voted = false;
    } else {
      // Toggle ON
      review.helpfulVotes.push({ userId });
      voted = true;
    }

    await review.save();

    return res.json({
      voted,
      helpfulCount: review.helpfulVotes.length,
      message: voted ? 'Marked as helpful.' : 'Helpful vote removed.',
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// POST /products/:productId/reviews/:reviewId/report
// Auth required — report a review as inappropriate
// ════════════════════════════════════════════════════════════════════════════════
router.post('/:reviewId/report', authenticate, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const { reason = '' } = req.body;

    const review = await Review.findOne({ _id: reviewId, productId, status: 'approved' });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    // Prevent duplicate reports from the same user
    const alreadyReported = review.reportedBy.some(
      r => r.userId?.toString() === req.user.id
    );
    if (alreadyReported) {
      return res.status(409).json({ message: 'You have already reported this review.' });
    }

    review.reportedBy.push({ userId: req.user.id, reason: reason.trim().slice(0, 200) });
    review.reportCount = review.reportedBy.length;

    await review.save();

    return res.json({ message: 'Review reported. Our team will look into it.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES  (prefix: /products/:productId/reviews/admin/*)
// ════════════════════════════════════════════════════════════════════════════════
const requireAdmin = require('../middleware/requireAdmin');

// ── GET /products/:productId/reviews/admin/all ────────────────────────────────
// All reviews for this product (any status) — admin only
router.get('/admin/all', requireAdmin, async (req, res) => {
  try {
    const { productId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;

    const {
      status,
      page  = 1,
      limit = 20,
    } = req.query;

    const filter = { productId };
    if (status && ['pending', 'approved', 'rejected'].includes(status)) {
      filter.status = status;
    }

    const parsedPage  = Math.max(1, Number(page));
    const parsedLimit = Math.min(100, Math.max(1, Number(limit)));
    const skip        = (parsedPage - 1) * parsedLimit;

    const [reviews, total] = await Promise.all([
      Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(parsedLimit).lean(),
      Review.countDocuments(filter),
    ]);

    return res.json({
      data: reviews,
      total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.ceil(total / parsedLimit),
    });
  } catch (err) {
    console.error('GET /reviews/admin/all error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── PATCH /products/:productId/reviews/admin/:reviewId/moderate ───────────────
// Approve or reject a review — admin only
router.patch('/admin/:reviewId/moderate', requireAdmin, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const { status, rejectionReason } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'status must be "approved" or "rejected".' });
    }
    if (status === 'rejected' && (!rejectionReason || !rejectionReason.trim())) {
      return res.status(400).json({ message: 'rejectionReason is required when rejecting a review.' });
    }

    const review = await Review.findOne({ _id: reviewId, productId });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    review.status          = status;
    review.rejectionReason = status === 'rejected' ? rejectionReason.trim() : '';

    await review.save();

    return res.json({
      message: `Review ${status} successfully.`,
      review: sanitizeReview(review, true),
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── DELETE /products/:productId/reviews/admin/:reviewId ───────────────────────
// Hard-delete any review — admin only
router.delete('/admin/:reviewId', requireAdmin, async (req, res) => {
  try {
    const { productId, reviewId } = req.params;
    if (!validateObjectId(productId, 'productId', res)) return;
    if (!validateObjectId(reviewId,  'reviewId',  res)) return;

    const review = await Review.findOneAndDelete({ _id: reviewId, productId });
    if (!review) return res.status(404).json({ message: 'Review not found.' });

    return res.json({ message: 'Review permanently deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Review not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
