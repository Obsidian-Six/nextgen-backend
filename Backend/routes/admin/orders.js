// routes/admin/orders.js - Order Management routes for Admin
const express = require('express');
const Order = require('../../models/Order');
const User = require('../../models/User');
const { sendOrderStatusUpdateEmail } = require('../../utils/email');

const router = express.Router();

/**
 * GET /admin/orders
 * Retrieves a list of all orders with pagination and filtering.
 * Query: ?page=1&limit=10&status=Pending&paymentStatus=Paid&search=ORD-XXX
 */
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const { status, paymentStatus, search } = req.query;
    const query = {};

    if (status) query.status = status;
    if (paymentStatus) query.paymentStatus = paymentStatus;

    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      
      // Look up users that match the email search to include their orders
      const matchedUsers = await User.find({ email: searchRegex }).select('_id');
      const userIds = matchedUsers.map(u => u._id);

      query.$or = [
        { orderNumber: searchRegex },
        { email: searchRegex },
        { userId: { $in: userIds } },
        { 'shippingAddress.fullName': searchRegex },
        { 'shippingAddress.phone': searchRegex }
      ];
    }

    const totalOrders = await Order.countDocuments(query);
    const orders = await Order.find(query)
      .populate('userId', 'email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.json({
      orders,
      page,
      limit,
      totalPages: Math.ceil(totalOrders / limit),
      totalOrders,
    });
  } catch (err) {
    console.error('GET /admin/orders error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /admin/orders/:id
 * Retrieve details of a specific order for administration.
 */
router.get('/:id', async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate('userId', 'email role');
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }
    res.json(order);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Order not found.' });
    console.error('GET /admin/orders/:id error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /admin/orders/:id/status
 * Updates the order status, payment status, tracking details, and status history.
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const { status, trackingNumber, carrier, estimatedDelivery, paymentStatus, note } = req.body || {};

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    let statusChanged = false;

    if (status && status !== order.status) {
      // Validate status values
      const validStatuses = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
      }
      order.status = status;
      statusChanged = true;
    }

    if (paymentStatus) {
      const validPaymentStatuses = ['Pending', 'Paid', 'Failed', 'Refunded'];
      if (!validPaymentStatuses.includes(paymentStatus)) {
        return res.status(400).json({ message: `Invalid paymentStatus. Must be one of: ${validPaymentStatuses.join(', ')}` });
      }
      order.paymentStatus = paymentStatus;
    }

    if (trackingNumber !== undefined) {
      order.trackingNumber = trackingNumber;
    }
    if (carrier !== undefined) {
      order.carrier = carrier;
    }
    if (estimatedDelivery !== undefined) {
      order.estimatedDelivery = estimatedDelivery;
    }

    // Add status history entry
    const emailNote = note || (statusChanged ? `Status updated to ${order.status}` : 'Order details updated by Admin');
    order.history.push({
      status: order.status,
      note: emailNote,
      updatedBy: 'Admin',
    });

    await order.save();

    // Send status update email asynchronously
    sendOrderStatusUpdateEmail(order, emailNote).catch(err =>
      console.error('Error sending admin status update email:', err)
    );

    res.json({ message: 'Order updated successfully.', order });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Order not found.' });
    console.error('PATCH /admin/orders/:id/status error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /admin/orders/:id
 * Force-deletes an order record from the system (Admin only cleanup).
 */
router.delete('/:id', async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    await order.deleteOne();
    res.json({ message: 'Order deleted successfully from database.' });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Order not found.' });
    console.error('DELETE /admin/orders/:id error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
