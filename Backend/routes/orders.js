// routes/orders.js - Order management routes (checkout, search, updates)
const express = require('express');
const crypto = require('crypto');
const Razorpay = require('razorpay');
const Order = require('../models/Order');
const UserCart = require('../models/UserCart');
const GuestCart = require('../models/GuestCart');
const Product = require('../models/Product');
const User = require('../models/User');
const authenticate = require('../middleware/authenticate');
const optionalAuth = require('../middleware/optionalAuth');
const { sendOrderConfirmationEmail, sendOrderStatusUpdateEmail } = require('../utils/email');
const { checkoutLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

// ── Razorpay SDK Instance ───────────────────────────────────────────────────
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_API_KEY,
  key_secret: process.env.RAZORPAY_API_SECRET_KEY,
});

// ── ADMIN ONLY MIDDLEWARE ───────────────────────────────────────────────────
async function adminOnly(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: 'Authentication required.' });
  }
  try {
    const user = await User.findById(req.user.id);
    if (user && user.role === 'admin') {
      next();
    } else {
      return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }
  } catch (err) {
    console.error('Admin middleware error:', err);
    res.status(500).json({ message: 'Internal server error during authorization.' });
  }
}

// ── STOCK HELPER FUNCTIONS ──────────────────────────────────────────────────
async function updateStock(productId, variantId, quantity) {
  if (variantId) {
    await Product.updateOne(
      { _id: productId, 'variants.options._id': variantId },
      { $inc: { 'variants.$[v].options.$[o].stock': -quantity } },
      { arrayFilters: [{ 'v.options._id': variantId }, { 'o._id': variantId }] }
    );
  } else {
    await Product.updateOne(
      { _id: productId },
      { $inc: { stock: -quantity } }
    );
  }
}

async function restoreStock(productId, variantId, quantity) {
  if (variantId) {
    await Product.updateOne(
      { _id: productId, 'variants.options._id': variantId },
      { $inc: { 'variants.$[v].options.$[o].stock': quantity } },
      { arrayFilters: [{ 'v.options._id': variantId }, { 'o._id': variantId }] }
    );
  } else {
    await Product.updateOne(
      { _id: productId },
      { $inc: { stock: quantity } }
    );
  }
}

// ── CHECKOUT CALCULATIONS HELPER ─────────────────────────────────────────────
function calculatePricing(subtotal, discount) {
  const shippingCost = subtotal > 100 ? 0 : 10;
  const taxableAmount = Math.max(0, subtotal - discount);
  const tax = +(taxableAmount * 0.08).toFixed(2); // 8% tax rate
  const total = +(taxableAmount + shippingCost + tax).toFixed(2);
  return { shippingCost, tax, total };
}

// ─────────────────────────────────────────────────────────────────────────────
// USER / GUEST ROUTES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /orders/checkout
 * Authenticated checkout flow. Places an order using the logged-in user's cart.
 */
router.post('/checkout', authenticate, checkoutLimiter, async (req, res) => {
  try {
    const { shippingAddress, billingAddress, paymentMethod = 'COD' } = req.body;

    if (!shippingAddress) {
      return res.status(400).json({ message: 'Shipping address is required.' });
    }

    const cart = await UserCart.findOne({ userId: req.user.id });
    if (!cart || cart.items.length === 0) {
      return res.status(400).json({ message: 'Your cart is empty.' });
    }

    // Validate product availability and stock
    for (const item of cart.items) {
      const product = await Product.findById(item.productId);
      if (!product || product.status !== 'active') {
        return res.status(400).json({ message: `Product "${item.name}" is no longer available.` });
      }

      if (item.variantId) {
        let variantFound = false;
        for (const v of product.variants) {
          const opt = v.options.id(item.variantId);
          if (opt) {
            variantFound = true;
            if (opt.stock < item.quantity) {
              return res.status(400).json({
                message: `Insufficient stock for "${item.name}" (${item.variantLabel}). Available: ${opt.stock}`,
              });
            }
            break;
          }
        }
        if (!variantFound) {
          return res.status(400).json({ message: `Variant for "${item.name}" is no longer available.` });
        }
      } else {
        if (product.stock < item.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for "${item.name}". Available: ${product.stock}`,
          });
        }
      }
    }

    // Deduct stock for all items
    for (const item of cart.items) {
      await updateStock(item.productId, item.variantId, item.quantity);
    }

    const subtotal = cart.subtotal;
    const discount = cart.discount;
    const { shippingCost, tax, total } = calculatePricing(subtotal, discount);

    // ── Razorpay: Create a payment order before saving to DB ────────────────
    let razorpayOrderId = null;
    if (paymentMethod === 'Razorpay') {
      const rpOrder = await razorpay.orders.create({
        amount: Math.round(total * 100), // Razorpay expects amount in paise (INR smallest unit)
        currency: 'INR',
        receipt: `receipt_${Date.now()}`,
      });
      razorpayOrderId = rpOrder.id;
    }

    const order = await Order.create({
      userId: req.user.id,
      email: req.user.email,
      items: cart.items.map(item => ({
        productId: item.productId,
        variantId: item.variantId,
        variantLabel: item.variantLabel,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        name: item.name,
        image: item.image,
        sku: item.sku,
      })),
      shippingAddress,
      billingAddress: billingAddress || shippingAddress,
      paymentMethod,
      // Razorpay orders stay Pending until verify-payment confirms the transaction
      paymentStatus: paymentMethod === 'COD' ? 'Pending' : 'Pending',
      subtotal,
      discount,
      couponCode: cart.couponCode,
      shippingCost,
      tax,
      total,
      status: 'Pending',
      razorpayOrderId,
    });

    // Clear user's cart
    cart.items = [];
    cart.couponCode = null;
    cart.discount = 0;
    await cart.save();

    // For Razorpay, return the key and razorpay order details too
    if (paymentMethod === 'Razorpay') {
      return res.status(201).json({
        order,
        razorpay: {
          key: process.env.RAZORPAY_API_KEY,
          razorpayOrderId,
          amount: Math.round(total * 100),
          currency: 'INR',
        },
      });
    }

    // COD order is completed/processed immediately, send email confirmation in background
    sendOrderConfirmationEmail(order).catch(err => console.error('Error sending COD confirmation email:', err));

    res.status(201).json({ order });
  } catch (err) {
    console.error('Checkout error:', err);
    res.status(500).json({ message: 'Internal server error during checkout.' });
  }
});

/**
 * POST /orders/guest-checkout
 * Guest checkout flow is disabled. Guest users must login to place orders.
 */
router.post('/guest-checkout', async (req, res) => {
  res.status(400).json({ message: 'Guest checkout is disabled. Please login or register to place your order.' });
});

// ─────────────────────────────────────────────────────────────────────────────
/**
 * POST /orders/verify-payment
 * Called by frontend after Razorpay payment dialog succeeds.
 * Verifies the HMAC-SHA256 signature from Razorpay to confirm the payment
 * is genuine and not tampered with.
 *
 * Body:
 *   razorpayOrderId   - the razorpay order ID returned during checkout
 *   razorpayPaymentId - the payment ID from Razorpay callback
 *   razorpaySignature - the HMAC signature from Razorpay callback
 *
 * On success: sets order paymentStatus = 'Paid', status = 'Processing'
 * On failure: sets order paymentStatus = 'Failed'
 */
router.post('/verify-payment', optionalAuth, checkoutLimiter, async (req, res) => {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({
        message: 'razorpayOrderId, razorpayPaymentId, and razorpaySignature are all required.',
      });
    }

    // Find the corresponding order in DB using the Razorpay order ID
    const order = await Order.findOne({ razorpayOrderId });
    if (!order) {
      return res.status(404).json({ message: 'Order not found for this Razorpay order ID.' });
    }

    // ── Signature Verification ───────────────────────────────────────────────
    // Razorpay signature = HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, secret)
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_API_SECRET_KEY)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    if (expectedSignature !== razorpaySignature) {
      // Signature mismatch — payment is tampered or fraudulent
      order.paymentStatus = 'Failed';
      order.history.push({
        status: order.status,
        note: 'Payment verification failed: signature mismatch.',
        updatedBy: 'Razorpay',
      });
      await order.save();

      return res.status(400).json({
        success: false,
        message: 'Payment verification failed. Invalid signature.',
      });
    }

    // ── Signature Valid: Mark order as paid ───────────────────────────────────
    order.paymentStatus = 'Paid';
    order.status = 'Processing';
    order.razorpayPaymentId = razorpayPaymentId;
    order.razorpaySignature = razorpaySignature;
    order.history.push({
      status: 'Processing',
      note: `Payment confirmed via Razorpay. Payment ID: ${razorpayPaymentId}`,
      updatedBy: 'Razorpay',
    });
    await order.save();

    // Send confirmation email asynchronously after payment verification
    sendOrderConfirmationEmail(order).catch(err => console.error('Error sending Razorpay confirmation email:', err));

    res.json({
      success: true,
      message: 'Payment verified successfully. Order is now being processed.',
      order,
    });
  } catch (err) {
    console.error('Verify payment error:', err);
    res.status(500).json({ message: 'Internal server error during payment verification.' });
  }
});

/**
 * GET /orders
 * Retrieves list of orders for the authenticated user.
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const query = { userId: req.user.id };

    const totalOrders = await Order.countDocuments(query);
    const orders = await Order.find(query)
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
    console.error('Fetch orders error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /orders/track
 * Public route to track order status using orderNumber and email.
 */
router.get('/track', async (req, res) => {
  try {
    const { orderNumber, email } = req.query;

    if (!orderNumber || !email) {
      return res.status(400).json({ message: 'Both orderNumber and email query parameters are required.' });
    }

    const normalizedOrderNumber = orderNumber.trim();
    const order = await Order.findOne({
      orderNumber: { $regex: new RegExp(`^${normalizedOrderNumber}$`, 'i') },
    }).populate('userId', 'email');

    if (!order) {
      return res.status(404).json({ message: 'Order not found or email mismatch.' });
    }

    const trackingEmail = email.trim().toLowerCase();
    let emailMatched = false;

    if (order.email && order.email.toLowerCase() === trackingEmail) {
      emailMatched = true;
    } else if (order.userId && order.userId.email && order.userId.email.toLowerCase() === trackingEmail) {
      emailMatched = true;
    }

    if (!emailMatched) {
      return res.status(404).json({ message: 'Order not found or email mismatch.' });
    }

    res.json({
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      shippingAddress: {
        fullName: order.shippingAddress.fullName,
        city: order.shippingAddress.city,
        state: order.shippingAddress.state,
        country: order.shippingAddress.country,
      },
      trackingNumber: order.trackingNumber,
      carrier: order.carrier,
      estimatedDelivery: order.estimatedDelivery,
      history: order.history,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      items: order.items.map(item => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        variantLabel: item.variantLabel,
        image: item.image,
      })),
      subtotal: order.subtotal,
      discount: order.discount,
      shippingCost: order.shippingCost,
      tax: order.tax,
      total: order.total,
    });
  } catch (err) {
    console.error('Order tracking error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * GET /orders/:id
 * Retrieve details of a specific order.
 * Accessible if:
 *   1. User is an admin
 *   2. Order belongs to the logged-in user
 *   3. Order belongs to the guest with matching X-Session-Id header
 */
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    // Authorization checks
    const sessionId = (req.headers['x-session-id'] || '').trim();
    let isAuthorized = false;

    // Check if user is admin or owner
    if (req.user) {
      if (order.userId && order.userId.toString() === req.user.id) {
        isAuthorized = true;
      } else {
        // Double check admin role
        const user = await User.findById(req.user.id);
        if (user && user.role === 'admin') {
          isAuthorized = true;
        }
      }
    }

    // Check if guest owns this order
    if (order.guestSessionId && order.guestSessionId === sessionId) {
      isAuthorized = true;
    }

    if (!isAuthorized) {
      return res.status(403).json({ message: 'Forbidden: You do not have access to this order.' });
    }

    res.json(order);
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Order not found.' });
    }
    console.error('Fetch order details error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});


router.post('/:id/cancel', optionalAuth, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    // Authorization checks
    const sessionId = (req.headers['x-session-id'] || '').trim();
    let isAuthorized = false;
    let cancelledBy = 'Guest';

    if (req.user) {
      cancelledBy = 'User';
      if (order.userId && order.userId.toString() === req.user.id) {
        isAuthorized = true;
      } else {
        const user = await User.findById(req.user.id);
        if (user && user.role === 'admin') {
          isAuthorized = true;
          cancelledBy = 'Admin';
        }
      }
    }

    if (order.guestSessionId && order.guestSessionId === sessionId) {
      isAuthorized = true;
    }

    if (!isAuthorized) {
      return res.status(403).json({ message: 'Forbidden: You cannot cancel this order.' });
    }

    // Check status eligibility
    if (!['Pending', 'Processing'].includes(order.status)) {
      return res.status(400).json({
        message: `Cannot cancel order in "${order.status}" status. Only Pending and Processing orders can be cancelled.`,
      });
    }

    // Restore stock
    for (const item of order.items) {
      await restoreStock(item.productId, item.variantId, item.quantity);
    }

    order.status = 'Cancelled';
    const note = (req.body && req.body.note) || 'Order cancelled by customer.';
    order.history.push({
      status: 'Cancelled',
      note,
      updatedBy: cancelledBy,
    });
    await order.save();

    // Send status update email for cancellation asynchronously
    sendOrderStatusUpdateEmail(order, `Order cancelled by ${cancelledBy}. Note: ${note}`).catch(err =>
      console.error('Error sending cancel order email:', err)
    );

    res.json({ message: 'Order cancelled successfully.', order });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Order not found.' });
    }
    console.error('Cancel order error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});


router.get('/admin/all', authenticate, adminOnly, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const { status, paymentStatus, search } = req.query;
    const query = {};

    if (status) query.status = status;
    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (search) {
      // Search by orderNumber or match customer emails
      const searchRegex = new RegExp(search, 'i');
      const matchedUsers = await User.find({ email: searchRegex }).select('_id');
      const userIds = matchedUsers.map(u => u._id);

      query.$or = [
        { orderNumber: searchRegex },
        { userId: { $in: userIds } },
        { 'shippingAddress.fullName': searchRegex },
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
    console.error('Admin fetch orders error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /orders/admin/:id/status
 * Update order status or tracking details.
 */
router.patch('/admin/:id/status', authenticate, adminOnly, async (req, res) => {
  try {
    const { status, trackingNumber, carrier, estimatedDelivery, paymentStatus, note } = req.body || {};

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: 'Order not found.' });
    }

    let statusChanged = false;

    if (status && status !== order.status) {
      order.status = status;
      statusChanged = true;
    }
    if (paymentStatus) {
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
      console.error('Error sending admin orders status update email:', err)
    );

    res.json({ message: 'Order updated successfully.', order });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Order not found.' });
    }
    console.error('Admin update order error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
