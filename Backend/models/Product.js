// models/Product.js - Mongoose schema for products (with variants & images)
const { Schema, model } = require('mongoose');

// ── Sub-document: Variant Option ──────────────────────────────────────────────
const VariantOptionSchema = new Schema(
  {
    value: { type: String, required: true, trim: true },
    price: { type: Number, default: null },
    stock: { type: Number, default: 0 },
    sku: { type: String, default: null, trim: true },
  },
  { _id: true }
);

// ── Sub-document: Variant ─────────────────────────────────────────────────────
const VariantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    options: [VariantOptionSchema],
  },
  { _id: true }
);

// ── Sub-document: Image ───────────────────────────────────────────────────────
const ImageSchema = new Schema(
  {
    url: { type: String, required: true },
    alt: { type: String, default: '' },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: true }
);

// ── Main Product schema ───────────────────────────────────────────────────────
const ProductSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    price: { type: Number, required: true },
    comparePrice: { type: Number, default: null },
    sku: { type: String, required: true, unique: true, trim: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    stock: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['active', 'draft', 'archived'],
      default: 'active',
    },
    tags: [{ type: String }],
    variants: [VariantSchema],
    images: [ImageSchema],
  },
  { timestamps: true }
);

// Ensure only one image can be isPrimary = true per product
ProductSchema.pre('save', function () {
  const primaries = this.images.filter(img => img.isPrimary);
  if (primaries.length > 1) {
    // Keep only the last one set as primary
    this.images.forEach(img => (img.isPrimary = false));
    primaries[primaries.length - 1].isPrimary = true;
  }
});

module.exports = model('Product', ProductSchema);
