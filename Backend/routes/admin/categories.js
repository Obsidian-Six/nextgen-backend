// routes/admin/categories.js - Category CRUD routes for Admin
const express = require('express');
const Category = require('../../models/Category');

const router = express.Router();

/**
 * GET /admin/categories
 * Returns all categories (flat or nested structure).
 * Query: ?nested=true
 */
router.get('/', async (req, res) => {
  try {
    const { nested } = req.query;
    const all = await Category.find().lean();

    if (nested === 'true') {
      const map = {};
      all.forEach(c => (map[c._id.toString()] = { ...c, children: [] }));
      const roots = [];
      all.forEach(c => {
        if (c.parentId && map[c.parentId.toString()]) {
          map[c.parentId.toString()].children.push(map[c._id.toString()]);
        } else {
          roots.push(map[c._id.toString()]);
        }
      });
      return res.json({ data: roots, total: all.length });
    }

    res.json({ data: all, total: all.length });
  } catch (err) {
    console.error('GET /admin/categories error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /admin/categories
 * Creates a new category.
 */
router.post('/', async (req, res) => {
  try {
    const { name, description, parentId } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Category name is required.' });
    }

    if (parentId) {
      const parent = await Category.findById(parentId);
      if (!parent) return res.status(400).json({ message: 'Parent category not found.' });
    }

    const slug = name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const existing = await Category.findOne({ slug });
    if (existing) {
      return res.status(409).json({ message: 'A category with that name already exists.' });
    }

    const category = await Category.create({
      name: name.trim(),
      slug,
      description: description || '',
      parentId: parentId || null,
    });

    res.status(201).json(category);
  } catch (err) {
    console.error('POST /admin/categories error:', err);
    if (err.code === 11000) return res.status(409).json({ message: 'Duplicate slug.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PUT /admin/categories/:id
 * Updates an existing category.
 */
router.put('/:id', async (req, res) => {
  try {
    const { name, description, parentId } = req.body;

    if (parentId) {
      // Prevent selecting itself as parent
      if (parentId === req.params.id) {
        return res.status(400).json({ message: 'A category cannot be its own parent.' });
      }
      const parent = await Category.findById(parentId);
      if (!parent) return res.status(400).json({ message: 'Parent category not found.' });
    }

    const updates = {};
    if (name !== undefined) {
      updates.name = name.trim();
      updates.slug = name.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    }
    if (description !== undefined) updates.description = description;
    if (parentId !== undefined) updates.parentId = parentId || null;

    const category = await Category.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    });
    if (!category) return res.status(404).json({ message: 'Category not found.' });
    res.json(category);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Category not found.' });
    if (err.code === 11000) return res.status(409).json({ message: 'Duplicate slug.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /admin/categories/:id
 * Deletes a category. Also unsets the parentId of any subcategories.
 */
router.delete('/:id', async (req, res) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) return res.status(404).json({ message: 'Category not found.' });

    // Update subcategories to not point to the deleted category anymore
    await Category.updateMany({ parentId: category._id }, { parentId: null });

    await category.deleteOne();
    res.json({ message: 'Category deleted successfully.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Category not found.' });
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
