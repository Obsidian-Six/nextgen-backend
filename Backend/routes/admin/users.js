// routes/admin/users.js - User Management routes for Admin
const express = require('express');
const User = require('../../models/User');
const Order = require('../../models/Order');

const router = express.Router();

/**
 * GET /admin/users
 * Returns a paginated, filterable list of users.
 * Query: ?page=1&limit=10&search=email&role=user|admin
 */
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const { search, role } = req.query;
    const query = {};

    if (role) {
      query.role = role;
    }

    if (search && search.trim()) {
      query.email = { $regex: search.trim(), $options: 'i' };
    }

    const totalUsers = await User.countDocuments(query);
    const users = await User.find(query)
      .select('-password') // Exclude password hash from list
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.json({
      users,
      page,
      limit,
      totalPages: Math.ceil(totalUsers / limit),
      totalUsers,
    });
  } catch (err) {
    console.error('GET /admin/users error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /admin/users/:id
 * Retrieve details of a single user, plus their order count/history.
 */
router.get('/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    // Include quick order count
    const orderCount = await Order.countDocuments({ userId: user._id });

    res.json({
      user,
      orderCount,
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'User not found.' });
    console.error('GET /admin/users/:id error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /admin/users/:id/role
 * Changes the role of a user (e.g. promoting a customer to admin).
 * Body: { role: 'user' | 'admin' }
 */
router.patch('/:id/role', async (req, res) => {
  try {
    const { role } = req.body;
    if (!role || !['user', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Valid role is required (user or admin).' });
    }

    // Prevent demoting oneself to avoid losing admin access accidentally
    if (req.user.id === req.params.id && role === 'user') {
      return res.status(400).json({ message: 'You cannot demote yourself. Another admin must perform this action.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    user.role = role;
    await user.save();

    res.json({
      message: 'User role updated successfully.',
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'User not found.' });
    console.error('PATCH /admin/users/:id/role error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /admin/users/:id
 * Permanently deletes a user from the system.
 */
router.delete('/:id', async (req, res) => {
  try {
    // Prevent deleting oneself
    if (req.user.id === req.params.id) {
      return res.status(400).json({ message: 'You cannot delete your own admin account.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    await user.deleteOne();
    res.json({ message: 'User account deleted successfully.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'User not found.' });
    console.error('DELETE /admin/users/:id error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
