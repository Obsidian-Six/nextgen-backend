// models/GuestCart.js - Mongoose schema for anonymous guest shopping carts
const { Schema, model } = require('mongoose');

// ── Sub-document: Cart Item ───────────────────────────────────────────────────
const CartItemSchema = new Schema(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    variantId: { type: Schema.Types.ObjectId, default: null },
    variantLabel: { type: String, default: '' },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    unitPrice: { type: Number, required: true },
    name: { type: String, required: true },
    image: { type: String, default: '' },
    sku: { type: String, default: '' },
  },
  { _id: true, timestamps: true }
);

CartItemSchema.virtual('subtotal').get(function () {
  return +(this.unitPrice * this.quantity).toFixed(2);
});

// ── Guest Cart schema ─────────────────────────────────────────────────────────
const GuestCartSchema = new Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    items: [CartItemSchema],
    couponCode: { type: String, default: null },
    discount: { type: Number, default: 0 },
    expiresAt: {
      type: Date,
      default: null,
      index: { expireAfterSeconds: 0 }, // TTL index
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ── Pre-save: auto-set expiresAt for guest carts ──────────────────────────────
GuestCartSchema.pre('save', function () {
  if (!this.expiresAt) {
    this.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  }
});

// ── Cart-level virtuals ───────────────────────────────────────────────────────
GuestCartSchema.virtual('itemCount').get(function () {
  return this.items.reduce((sum, item) => sum + item.quantity, 0);
});

GuestCartSchema.virtual('subtotal').get(function () {
  return +this.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2);
});

GuestCartSchema.virtual('total').get(function () {
  return +(this.subtotal - this.discount).toFixed(2);
});

module.exports = model('GuestCart', GuestCartSchema);
