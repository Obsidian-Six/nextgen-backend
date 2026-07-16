// routes/admin/dashboard.js - Admin dashboard analytics endpoints
const express = require('express');
const Order = require('../../models/Order');
const Product = require('../../models/Product');
const User = require('../../models/User');

const router = express.Router();

/**
 * GET /admin/dashboard/stats
 * Retrieves key metrics for the admin dashboard.
 */
router.get('/stats', async (req, res) => {
  try {
    // 1. Total revenue (only Paid orders)
    const revenueResult = await Order.aggregate([
      { $match: { paymentStatus: 'Paid' } },
      { $group: { _id: null, totalRevenue: { $sum: '$total' } } }
    ]);
    const totalRevenue = revenueResult.length > 0 ? revenueResult[0].totalRevenue : 0;

    // 2. Count of total orders
    const totalOrders = await Order.countDocuments();

    // 3. Count of total users (role: 'user')
    const totalUsers = await User.countDocuments({ role: 'user' });

    // 4. Count of total products
    const totalProducts = await Product.countDocuments();

    // 5. Low stock products (stock <= 5)
    const lowStockProducts = await Product.countDocuments({ stock: { $lte: 5 } });

    // 6. Pending orders
    const pendingOrders = await Order.countDocuments({ status: 'Pending' });

    // 7. Orders by status breakdown
    const ordersByStatus = await Order.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);
    const statusBreakdown = {
      Pending: 0,
      Processing: 0,
      Shipped: 0,
      Delivered: 0,
      Cancelled: 0
    };
    ordersByStatus.forEach(item => {
      if (statusBreakdown[item._id] !== undefined) {
        statusBreakdown[item._id] = item.count;
      }
    });

    res.json({
      totalRevenue: +totalRevenue.toFixed(2),
      totalOrders,
      totalUsers,
      totalProducts,
      lowStockProducts,
      pendingOrders,
      statusBreakdown
    });
  } catch (err) {
    console.error('GET /admin/dashboard/stats error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

router.get('/revenue', async (req, res) => {
  try {
    const { period = '30d' } = req.query;
    let daysToLookBack = 30;

    if (period === '7d') daysToLookBack = 7;
    else if (period === '90d') daysToLookBack = 90;

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - daysToLookBack);
    startDate.setHours(0, 0, 0, 0);

    const revenueData = await Order.aggregate([
      {
        $match: {
          paymentStatus: 'Paid',
          createdAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          revenue: { $sum: '$total' },
          orderCount: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Fill in days with zero revenue
    const timeline = [];
    for (let i = daysToLookBack - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const match = revenueData.find(item => item._id === dateStr);
      timeline.push({
        date: dateStr,
        revenue: match ? +match.revenue.toFixed(2) : 0,
        orders: match ? match.orderCount : 0
      });
    }

    res.json(timeline);
  } catch (err) {
    console.error('GET /admin/dashboard/revenue error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /admin/dashboard/recent-orders
 * Retrieves latest orders for simple tables.
 * Query params: ?limit=N (default 5)
 */
router.get('/recent-orders', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 5;
    const orders = await Order.find()
      .populate('userId', 'email')
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json(orders);
  } catch (err) {
    console.error('GET /admin/dashboard/recent-orders error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /admin/dashboard/top-products
 * Aggregates top-selling products.
 * Query params: ?limit=N (default 5)
 */
router.get('/top-products', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 5;
    const topProducts = await Order.aggregate([
      { $match: { status: { $ne: 'Cancelled' } } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.productId',
          name: { $first: '$items.name' },
          sku: { $first: '$items.sku' },
          image: { $first: '$items.image' },
          unitsSold: { $sum: '$items.quantity' },
          revenue: { $sum: { $multiply: ['$items.unitPrice', '$items.quantity'] } }
        }
      },
      { $sort: { unitsSold: -1 } },
      { $limit: limit }
    ]);

    res.json(topProducts);
  } catch (err) {
    console.error('GET /admin/dashboard/top-products error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
