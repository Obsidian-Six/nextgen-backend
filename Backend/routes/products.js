
const express = require('express');
const path = require('path');
const fs = require('fs');

const { upload } = require('../utils/upload');
const Product = require('../models/Product');
const Category = require('../models/Category');

const router = express.Router();


function imageUrl(req, filename) {
  return `${req.protocol}://${req.get('host')}/uploads/${filename}`;
}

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

    // ── Filters ─────────────────────────────────────────────────────────────
    if (categoryId) filter.categoryId = categoryId;

    if (status) {
      filter.status = status;
    } else {
      // Default: only return active products in listings
      filter.status = 'active';
    }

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

    // ── Sorting ─────────────────────────────────────────────────────────────
    const ALLOWED_SORT_FIELDS = ['name', 'price', 'stock', 'createdAt', 'updatedAt'];
    const sortField = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
    const sortOrder = order === 'asc' ? 1 : -1;
    const sort = { [sortField]: sortOrder };

    // ── Pagination ───────────────────────────────────────────────────────────
    const parsedPage = Math.max(1, Number(page));
    const parsedLimit = Math.min(100, Math.max(1, Number(limit)));
    const skip = (parsedPage - 1) * parsedLimit;

    // ── Query ────────────────────────────────────────────────────────────────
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
    console.error('GET /products error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── GET /products/:id ─────────────────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .populate('categoryId', 'name slug')
      .lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    // Calculate overall stock status
    const stock = product.stock !== undefined ? product.stock : 0;
    let overallStockStatus = 'out_of_stock';
    if (stock > 5) {
      overallStockStatus = 'in_stock';
    } else if (stock > 0) {
      overallStockStatus = 'low_stock';
    }

    // Map over variants and options to compute individual option stock status
    let variants = product.variants;
    if (variants && variants.length > 0) {
      variants = variants.map(v => ({
        ...v,
        options: v.options.map(opt => {
          const optStock = opt.stock !== undefined ? opt.stock : 0;
          let optStockStatus = 'out_of_stock';
          if (optStock > 5) {
            optStockStatus = 'in_stock';
          } else if (optStock > 0) {
            optStockStatus = 'low_stock';
          }
          return {
            ...opt,
            stockStatus: optStockStatus,
          };
        }),
      }));
    }

    const productWithStockStatus = {
      ...product,
      variants,
      overallStockStatus,
      totalStock: stock,
    };

    res.json(productWithStockStatus);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});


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
    console.error('POST /products error:', err);
    if (err.code === 11000) return res.status(409).json({ message: 'Duplicate SKU.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});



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


router.delete('/:id', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    // Delete physical image files from disk
    product.images.forEach(img => {
      const filename = path.basename(img.url);
      const filepath = path.join(__dirname, '..', 'uploads', filename);
      if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
    });

    await product.deleteOne();
    res.json({ message: 'Product deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});



router.get('/:id/variants', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    res.json({ data: product.variants });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});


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

// ── DELETE /products/:id/variants/:variantId ──────────────────────────────────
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

// ════════════════════════════════════════════════════════════════════════════════
// IMAGES
// ════════════════════════════════════════════════════════════════════════════════

// ── GET /products/:id/images ──────────────────────────────────────────────────
router.get('/:id/images', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    res.json({ data: product.images });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── POST /products/:id/images ─────────────────────────────────────────────────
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

// ── PUT /products/:id/images/:imageId ────────────────────────────────────────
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

    // Delete physical file
    const filename = path.basename(image.url);
    const filepath = path.join(__dirname, '..', 'uploads', filename);
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);

    image.deleteOne();
    await product.save();
    res.json({ message: 'Image deleted.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or image not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── PUT /products/:id/images/reorder ──────────────────────────────────────────
router.put('/:id/images/reorder', async (req, res) => {
  try {
    const { imageIds } = req.body;
    if (!Array.isArray(imageIds)) {
      return res.status(400).json({ message: 'imageIds must be an array of image ID strings.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    // Reorder based on imageIds
    const reorderedImages = [];
    imageIds.forEach(id => {
      const img = product.images.id(id);
      if (img) {
        reorderedImages.push(img);
      }
    });

    // Add any remaining images that were not in the imageIds list to the end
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

// ── GET /products/:id/stock-status ────────────────────────────────────────────
router.get('/:id/stock-status', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id).lean();
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const mainStock = product.stock !== undefined ? product.stock : 0;
    let overallStockStatus = 'out_of_stock';
    if (mainStock > 5) {
      overallStockStatus = 'in_stock';
    } else if (mainStock > 0) {
      overallStockStatus = 'low_stock';
    }

    const variantsStockInfo = (product.variants || []).map(v => ({
      variantId: v._id,
      name: v.name,
      options: v.options.map(opt => {
        const optStock = opt.stock !== undefined ? opt.stock : 0;
        let optStockStatus = 'out_of_stock';
        if (optStock > 5) {
          optStockStatus = 'in_stock';
        } else if (optStock > 0) {
          optStockStatus = 'low_stock';
        }
        return {
          optionId: opt._id,
          value: opt.value,
          stock: optStock,
          stockStatus: optStockStatus,
          price: opt.price !== null ? opt.price : product.price,
          sku: opt.sku !== null && opt.sku !== '' ? opt.sku : product.sku,
        };
      }),
    }));

    res.json({
      productId: product._id,
      name: product.name,
      sku: product.sku,
      mainStock,
      overallStockStatus,
      variants: variantsStockInfo,
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── GET /products/:id/variants/:variantOptionId/stock ─────────────────────────
router.get('/:id/variants/:variantOptionId/stock', async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    let option = null;
    let parentVariant = null;

    for (const v of product.variants) {
      const opt = v.options.id(req.params.variantOptionId);
      if (opt) {
        option = opt;
        parentVariant = v;
        break;
      }
    }

    if (!option) {
      return res.status(404).json({ message: 'Variant option not found.' });
    }

    const optStock = option.stock !== undefined ? option.stock : 0;
    let optStockStatus = 'out_of_stock';
    if (optStock > 5) {
      optStockStatus = 'in_stock';
    } else if (optStock > 0) {
      optStockStatus = 'low_stock';
    }

    res.json({
      variantOptionId: option._id,
      value: option.value,
      variantName: parentVariant.name,
      price: option.price !== null ? option.price : product.price,
      sku: option.sku !== null && option.sku !== '' ? option.sku : product.sku,
      stock: optStock,
      inStock: optStock > 0,
      stockStatus: optStockStatus,
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product or variant option not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── POST /products/:id/check-stock ────────────────────────────────────────────
router.post('/:id/check-stock', async (req, res) => {
  try {
    const { variantOptionId, quantity = 1 } = req.body;
    const requestedQty = Number(quantity);

    if (isNaN(requestedQty) || requestedQty < 1) {
      return res.status(400).json({ message: 'Quantity must be a valid number greater than or equal to 1.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    if (product.status !== 'active') {
      return res.status(400).json({ message: 'Product is not available for purchase.' });
    }

    let availableStock = 0;
    let sku = product.sku;
    let price = product.price;

    if (variantOptionId) {
      let option = null;
      for (const v of product.variants) {
        const opt = v.options.id(variantOptionId);
        if (opt) {
          option = opt;
          break;
        }
      }

      if (!option) {
        return res.status(404).json({ message: 'Variant option not found.' });
      }

      availableStock = option.stock !== undefined ? option.stock : 0;
      if (option.sku !== null && option.sku !== '') sku = option.sku;
      if (option.price !== null) price = option.price;
    } else {
      availableStock = product.stock !== undefined ? product.stock : 0;
    }

    const inStock = availableStock >= requestedQty;

    res.json({
      productId: product._id,
      variantOptionId: variantOptionId || null,
      inStock,
      availableStock,
      requestedQuantity: requestedQty,
      price,
      sku,
      message: inStock 
        ? 'Stock is available.' 
        : `Only ${availableStock} units available.`
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

// ── Multer error handler ──────────────────────────────────────────────────────
router.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'File too large. Maximum size is 5 MB.' });
  if (err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ message: 'Too many files. Maximum is 10 per request.' });
  if (err.message && err.message.startsWith('Unsupported file type')) return res.status(400).json({ message: err.message });
  next(err);
});

module.exports = router;
