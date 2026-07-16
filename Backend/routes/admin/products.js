// routes/admin/products.js - Product Management routes for Admin
const express = require('express');
const path = require('path');
const fs = require('fs');
const { upload } = require('../../utils/upload');
const Product = require('../../models/Product');
const Category = require('../../models/Category');

const router = express.Router();

// Helper to generate full image URL
function imageUrl(req, filename) {
  return `${req.protocol}://${req.get('host')}/uploads/${filename}`;
}

/**
 * GET /admin/products
 * Retrieves a list of all products with pagination and filters (including inactive/draft/archived).
 */
router.get('/', async (req, res) => {
  try {
    const {
      search,
      categoryId,
      status,
      tags,
      minPrice,
      maxPrice,
      inStock,
      sortBy = 'createdAt',
      order = 'desc',
      page = 1,
      limit = 20,
    } = req.query;

    const filter = {};

    if (search && search.trim()) {
      const q = search.trim();
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
        { sku: { $regex: q, $options: 'i' } },
        { tags: { $regex: q, $options: 'i' } },
      ];
    }

    if (categoryId) filter.categoryId = categoryId;
    if (status) filter.status = status; // Admin can specify any status (active/draft/archived)

    if (tags) {
      const tagList = tags.split(',').map(t => t.trim()).filter(Boolean);
      if (tagList.length) filter.tags = { $in: tagList };
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined) filter.price.$gte = Number(minPrice);
      if (maxPrice !== undefined) filter.price.$lte = Number(maxPrice);
    }

    if (inStock === 'true') filter.stock = { $gt: 0 };
    if (inStock === 'false') filter.stock = { $eq: 0 };

    const ALLOWED_SORT_FIELDS = ['name', 'price', 'stock', 'createdAt', 'updatedAt'];
    const sortField = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
    const sortOrder = order === 'asc' ? 1 : -1;
    const sort = { [sortField]: sortOrder };

    const parsedPage = Math.max(1, Number(page));
    const parsedLimit = Math.min(100, Math.max(1, Number(limit)));
    const skip = (parsedPage - 1) * parsedLimit;

    const [data, total] = await Promise.all([
      Product.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(parsedLimit)
        .populate('categoryId', 'name slug')
        .lean(),
      Product.countDocuments(filter),
    ]);

    res.json({
      data,
      total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.ceil(total / parsedLimit),
    });
  } catch (err) {
    console.error('GET /admin/products error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /admin/products
 * Creates a new product.
 */
router.post('/', async (req, res) => {
  try {
    const { name, description, price, comparePrice, sku, categoryId, stock, status, tags } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ message: 'Product name is required.' });
    if (price === undefined || isNaN(Number(price))) return res.status(400).json({ message: 'A valid price is required.' });
    if (!sku || !sku.trim()) return res.status(400).json({ message: 'SKU is required.' });

    const skuExists = await Product.findOne({ sku: sku.trim() });
    if (skuExists) return res.status(409).json({ message: `SKU "${sku}" already exists.` });

    if (categoryId) {
      const cat = await Category.findById(categoryId);
      if (!cat) return res.status(400).json({ message: 'Category not found.' });
    }

    const product = await Product.create({
      name: name.trim(),
      description: description || '',
      price: Number(price),
      comparePrice: comparePrice ? Number(comparePrice) : null,
      sku: sku.trim(),
      categoryId: categoryId || null,
      stock: stock !== undefined ? Number(stock) : 0,
      status: status || 'active',
      tags: Array.isArray(tags) ? tags : tags ? [tags] : [],
    });

    res.status(201).json(product);
  } catch (err) {
    console.error('POST /admin/products error:', err);
    if (err.code === 11000) return res.status(409).json({ message: 'Duplicate SKU.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /admin/products/:id/status
 * Quickly updates the status of a product (active, draft, archived).
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    if (!status || !['active', 'draft', 'archived'].includes(status)) {
      return res.status(400).json({ message: 'Valid status is required (active, draft, archived).' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    product.status = status;
    await product.save();

    res.json({ message: `Product status updated to ${status}.`, product });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PUT /admin/products/:id
 * Updates an existing product's main fields.
 */
router.put('/:id', async (req, res) => {
  try {
    const { name, description, price, comparePrice, sku, categoryId, stock, status, tags } = req.body;

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    if (sku) {
      const existing = await Product.findOne({ sku: sku.trim(), _id: { $ne: req.params.id } });
      if (existing) return res.status(409).json({ message: `SKU "${sku}" is already used by another product.` });
    }

    if (categoryId) {
      const cat = await Category.findById(categoryId);
      if (!cat) return res.status(400).json({ message: 'Category not found.' });
    }

    if (name !== undefined) product.name = name.trim();
    if (description !== undefined) product.description = description;
    if (price !== undefined) product.price = Number(price);
    if (comparePrice !== undefined) product.comparePrice = comparePrice ? Number(comparePrice) : null;
    if (sku !== undefined) product.sku = sku.trim();
    if (categoryId !== undefined) product.categoryId = categoryId || null;
    if (stock !== undefined) product.stock = Number(stock);
    if (status !== undefined) product.status = status;
    if (tags !== undefined) product.tags = Array.isArray(tags) ? tags : [tags];

    await product.save();
    res.json(product);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    if (err.code === 11000) return res.status(409).json({ message: 'Duplicate SKU.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /admin/products/:id
 * Deletes a product along with its local gallery images from disk.
 */
router.delete('/:id', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    // Delete physical image files from disk
    product.images.forEach(img => {
      const filename = path.basename(img.url);
      const filepath = path.join(__dirname, '..', '..', 'uploads', filename);
      if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
    });

    await product.deleteOne();
    res.json({ message: 'Product deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── VARIANTS SUB-ROUTES ──────────────────────────────────────────────────────

router.post('/:id/variants', async (req, res) => {
  try {
    const { name, options } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ message: 'Variant name is required.' });

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    product.variants.push({ name: name.trim(), options: options || [] });
    await product.save();

    const variant = product.variants[product.variants.length - 1];
    res.status(201).json(variant);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

router.put('/:id/variants/:variantId', async (req, res) => {
  try {
    const { name, options } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const variant = product.variants.id(req.params.variantId);
    if (!variant) return res.status(404).json({ message: 'Variant not found.' });

    if (name !== undefined) variant.name = name.trim();
    if (options !== undefined) variant.options = options;

    await product.save();
    res.json(variant);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or variant not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

router.delete('/:id/variants/:variantId', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const variant = product.variants.id(req.params.variantId);
    if (!variant) return res.status(404).json({ message: 'Variant not found.' });

    variant.deleteOne();
    await product.save();
    res.json({ message: 'Variant deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or variant not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── GALLERY IMAGES SUB-ROUTES ───────────────────────────────────────────────

router.post(
  '/:id/images',
  async (req, res, next) => {
    try {
      const exists = await Product.exists({ _id: req.params.id });
      if (!exists) return res.status(404).json({ message: 'Product not found.' });
      next();
    } catch (err) {
      if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
      next(err);
    }
  },
  upload.array('images', 10),
  async (req, res) => {
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ message: 'No image files provided. Use field name "images".' });
      }

      const product = await Product.findById(req.params.id);
      const { alt, isPrimary } = req.body;
      const uploaded = [];

      req.files.forEach((file, idx) => {
        const url = imageUrl(req, file.filename);
        const primary = idx === 0 && (isPrimary === 'true' || isPrimary === true);
        if (primary) product.images.forEach(img => (img.isPrimary = false));
        product.images.push({ url, alt: alt || file.originalname, isPrimary: primary });
        uploaded.push(product.images[product.images.length - 1]);
      });

      await product.save();
      res.status(201).json({ data: uploaded, count: uploaded.length });
    } catch (err) {
      res.status(500).json({ message: 'Internal server error.' });
    }
  }
);

router.put('/:id/images/:imageId', async (req, res) => {
  try {
    const { alt, isPrimary } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const image = product.images.id(req.params.imageId);
    if (!image) return res.status(404).json({ message: 'Image not found.' });

    if (alt !== undefined) image.alt = alt;
    if (isPrimary !== undefined) {
      if (isPrimary) product.images.forEach(img => (img.isPrimary = false));
      image.isPrimary = !!isPrimary;
    }

    await product.save();
    res.json(image);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or image not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

router.delete('/:id/images/:imageId', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const image = product.images.id(req.params.imageId);
    if (!image) return res.status(404).json({ message: 'Image not found.' });

    const filename = path.basename(image.url);
    const filepath = path.join(__dirname, '..', '..', 'uploads', filename);
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);

    image.deleteOne();
    await product.save();
    res.json({ message: 'Image deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or image not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

router.put('/:id/images/reorder', async (req, res) => {
  try {
    const { imageIds } = req.body;
    if (!Array.isArray(imageIds)) {
      return res.status(400).json({ message: 'imageIds must be an array of image ID strings.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const reorderedImages = [];
    imageIds.forEach(id => {
      const img = product.images.id(id);
      if (img) {
        reorderedImages.push(img);
      }
    });

    product.images.forEach(img => {
      if (!imageIds.includes(img._id.toString())) {
        reorderedImages.push(img);
      }
    });

    product.images = reorderedImages;
    await product.save();

    res.json({ message: 'Gallery order updated successfully.', data: product.images });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
