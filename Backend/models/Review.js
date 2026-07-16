// models/Review.js - Customer product reviews with moderation support
const { Schema, model } = require('mongoose');

// ── Sub-document: Helpful votes ────────────────────────────────────────────────
const HelpfulVoteSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false }
);

// ── Main Review Schema ─────────────────────────────────────────────────────────
const ReviewSchema = new Schema(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    // Snapshot of user display name at time of review (so it persists if user changes name)
    authorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    // Optional: tie review to a specific verified purchase
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
      index: true,
    },
    // Whether the reviewer actually purchased the product
    isVerifiedPurchase: {
      type: Boolean,
      default: false,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 2000,
    },
    // Admin moderation
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    // Admin rejection reason (visible only to admin)
    rejectionReason: {
      type: String,
      default: '',
    },
    // Helpful votes from other users
    helpfulVotes: [HelpfulVoteSchema],
    // Reported by users as inappropriate
    reportCount: {
      type: Number,
      default: 0,
    },
    reportedBy: [
      {
        userId: { type: Schema.Types.ObjectId, ref: 'User' },
        reason: { type: String, default: '' },
        _id: false,
      },
    ],
    // Optional media attached to review (image URLs)
    images: [{ type: String }],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ── Virtual: helpful vote count ────────────────────────────────────────────────
ReviewSchema.virtual('helpfulCount').get(function () {
  return this.helpfulVotes ? this.helpfulVotes.length : 0;
});

// ── Indexes ────────────────────────────────────────────────────────────────────
// Ensure a user can only leave ONE review per product
ReviewSchema.index({ productId: 1, userId: 1 }, { unique: true, sparse: true });

// Fast lookup: approved reviews for a product sorted by date
ReviewSchema.index({ productId: 1, status: 1, createdAt: -1 });

// Fast lookup: reviews by user
ReviewSchema.index({ userId: 1, createdAt: -1 });

// ── Static: Recalculate product rating aggregate ───────────────────────────────
// Call this after any review create / update / delete to keep product stats fresh
ReviewSchema.statics.getProductStats = async function (productId) {
  const result = await this.aggregate([
    { $match: { productId: productId, status: 'approved' } },
    {
      $group: {
        _id: '$productId',
        averageRating: { $avg: '$rating' },
        totalReviews: { $sum: 1 },
        ratingBreakdown: {
          $push: '$rating',
        },
      },
    },
  ]);

  if (!result.length) {
    return { averageRating: 0, totalReviews: 0, ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };
  }

  const { averageRating, totalReviews, ratingBreakdown } = result[0];

  // Build distribution map
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  ratingBreakdown.forEach(r => {
    const star = Math.round(r);
    if (distribution[star] !== undefined) distribution[star]++;
  });

  return {
    averageRating: Math.round(averageRating * 10) / 10,
    totalReviews,
    ratingBreakdown: distribution,
  };
};

module.exports = model('Review', ReviewSchema);
