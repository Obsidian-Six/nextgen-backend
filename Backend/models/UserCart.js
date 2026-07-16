// models/UserCart.js - Mongoose schema for logged-in user shopping carts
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

// ── User Cart schema ───────────────────────────────────────────────────────────
const UserCartSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    items: [CartItemSchema],
    couponCode: { type: String, default: null },
    discount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ── Cart-level virtuals ────────────────────────────────────────────────────────
UserCartSchema.virtual('itemCount').get(function () {
  return this.items.reduce((sum, item) => sum + item.quantity, 0);
});

UserCartSchema.virtual('subtotal').get(function () {
  return +this.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2);
});

UserCartSchema.virtual('total').get(function () {
  return +(this.subtotal - this.discount).toFixed(2);
});

module.exports = model('UserCart', UserCartSchema);
