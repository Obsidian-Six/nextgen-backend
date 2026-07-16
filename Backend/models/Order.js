// models/Order.js - Mongoose schema for customer orders
const { Schema, model } = require('mongoose');
const crypto = require('crypto');

// ── Sub-document: Order Item (snapshot at purchase time) ──────────────────────
const OrderItemSchema = new Schema(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    variantId: { type: Schema.Types.ObjectId, default: null },
    variantLabel: { type: String, default: '' },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true },
    name: { type: String, required: true },
    image: { type: String, default: '' },
    sku: { type: String, default: '' },
  },
  { _id: true, timestamps: true }
);

OrderItemSchema.virtual('subtotal').get(function () {
  return +(this.unitPrice * this.quantity).toFixed(2);
});

// ── Sub-document: Address ──────────────────────────────────────────────────────
const AddressSchema = new Schema({
  fullName: { type: String, required: true, trim: true },
  addressLine1: { type: String, required: true, trim: true },
  addressLine2: { type: String, default: '', trim: true },
  city: { type: String, required: true, trim: true },
  state: { type: String, required: true, trim: true },
  postalCode: { type: String, required: true, trim: true },
  country: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
});

// ── Sub-document: Status History ───────────────────────────────────────────────
const StatusHistorySchema = new Schema({
  status: {
    type: String,
    required: true,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
  note: { type: String, default: '' },
  updatedBy: { type: String, default: 'System' },
});

// ── Main Order Schema ──────────────────────────────────────────────────────────
const OrderSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    guestSessionId: {
      type: String,
      default: null,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    items: [OrderItemSchema],
    shippingAddress: {
      type: AddressSchema,
      required: true,
    },
    billingAddress: {
      type: AddressSchema,
      default: null,
    },
    paymentMethod: {
      type: String,
      required: true,
      default: 'COD', // Cash On Delivery, Stripe, PayPal, etc.
    },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Paid', 'Failed', 'Refunded'],
      default: 'Pending',
    },
    paymentDetails: {
      type: Schema.Types.Mixed,
      default: {},
    },
    shippingMethod: {
      type: String,
      default: 'Standard',
    },
    shippingCost: {
      type: Number,
      default: 0,
    },
    tax: {
      type: Number,
      default: 0,
    },
    subtotal: {
      type: Number,
      required: true,
    },
    discount: {
      type: Number,
      default: 0,
    },
    couponCode: {
      type: String,
      default: null,
    },
    total: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Pending',
      index: true,
    },
    trackingNumber: {
      type: String,
      default: null,
    },
    carrier: {
      type: String,
      default: null,
    },
    estimatedDelivery: {
      type: Date,
      default: null,
    },
    // ── Razorpay fields ──────────────────────────────────────────────────────
    razorpayOrderId: {
      type: String,
      default: null,
      index: true,
    },
    razorpayPaymentId: {
      type: String,
      default: null,
    },
    razorpaySignature: {
      type: String,
      default: null,
    },
    history: [StatusHistorySchema],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ── Pre-validate Hook: Auto-generate orderNumber & set initial history ────────
OrderSchema.pre('validate', function () {
  if (!this.orderNumber) {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase(); // 6 character random hex
    this.orderNumber = `ORD-${dateStr}-${randomHex}`;
  }
});

// Set initial history event on creation
OrderSchema.pre('save', function () {
  if (this.isNew && (!this.history || this.history.length === 0)) {
    this.history.push({
      status: this.status,
      note: 'Order placed successfully.',
      updatedBy: this.userId ? 'User' : 'Guest',
    });
  }
});

module.exports = model('Order', OrderSchema);
