// routes/guestCart.js - Guest (unauthenticated) shopping cart routes
//
// Identity: The client generates a random UUID on first visit and sends it
// via the  X-Session-Id  request header on every call.
// The guest cart lives in the same Cart collection but uses the `sessionId`
// field instead of `userId`, and expires automatically after 7 days (TTL).
//
// Typical client flow:
//   1. Generate sessionId = crypto.randomUUID() → store in localStorage
//   2. Send header:  X-Session-Id: <uuid>  on all /guest-cart requests
//   3. On successful login, call  POST /cart/merge  with the same header
//      to move all guest items into the authenticated user cart.

const express = require('express');
const GuestCart = require('../models/GuestCart');
const Product = require('../models/Product');

const router = express.Router();

function getSessionId(req, res) {
  const sessionId = (req.headers['x-session-id'] || '').trim();
  if (!sessionId) {
    res.status(400).json({ message: 'X-Session-Id header is required.' });
    return null;
  }
  return sessionId;
}

/** Get or create a guest cart for the given sessionId. */
async function getOrCreateGuestCart(sessionId) {
  let cart = await GuestCart.findOne({ sessionId });
  if (!cart) {
    cart = await GuestCart.create({
      sessionId,
      items: [],
      // expiresAt is set by pre-save hook in the model
    });
  }
  return cart;
}

// Mock coupon table (shared with user cart — swap for DB lookup later)
const MOCK_COUPONS = {
  SAVE10: 10,
  SAVE50: 50,
};

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /guest-cart
 * Returns the guest cart for this session.
 */
router.get('/', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const cart = await GuestCart.findOne({ sessionId })
      .populate('items.productId', 'name sku status stock images')
      .lean({ virtuals: true });

    if (!cart) return res.json({ items: [], itemCount: 0, subtotal: 0, total: 0 });
    res.json(cart);
  } catch (err) {
    console.error('GET /guest-cart error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /guest-cart/items
 * Add a product to the guest cart (or increase quantity if already present).
 *
 * Body:
 *   productId    - required
 *   quantity     - optional, default 1
 *   variantId    - optional
 *   variantLabel - optional  e.g. "Size: L"
 */
router.post('/items', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const { productId, quantity = 1, variantId = null, variantLabel = '' } = req.body;

    if (!productId) return res.status(400).json({ message: 'productId is required.' });
    if (Number(quantity) < 1) return res.status(400).json({ message: 'Quantity must be at least 1.' });

    // Validate product
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    if (product.status !== 'active') return res.status(400).json({ message: 'Product is not available.' });

    // Check stock
    if (product.stock !== undefined && product.stock < Number(quantity)) {
      return res.status(400).json({ message: `Only ${product.stock} units available.` });
    }

    const cart = await getOrCreateGuestCart(sessionId);

    // Check if same product+variant already in cart
    const existingIdx = cart.items.findIndex(
      item =>
        item.productId.toString() === productId &&
        (item.variantId ? item.variantId.toString() : null) === (variantId || null)
    );

    if (existingIdx > -1) {
      cart.items[existingIdx].quantity += Number(quantity);
    } else {
      // Resolve variant price if applicable
      let unitPrice = product.price;
      if (variantId) {
        for (const v of product.variants) {
          const opt = v.options.id ? v.options.id(variantId) : null;
          if (opt && opt.price != null) { unitPrice = opt.price; break; }
        }
      }

      const primaryImage = product.images.find(img => img.isPrimary) || product.images[0];

      cart.items.push({
        productId,
        variantId: variantId || null,
        variantLabel,
        quantity: Number(quantity),
        unitPrice,
        name: product.name,
        sku: product.sku,
        image: primaryImage ? primaryImage.url : '',
      });
    }

    // Refresh TTL on every interaction
    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();

    res.status(201).json(cart.toObject({ virtuals: true }));
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    console.error('POST /guest-cart/items error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /guest-cart/items/:itemId
 * Update quantity of a specific item. Set quantity ≤ 0 to remove.
 *
 * Body: { quantity }
 */
router.patch('/items/:itemId', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const { quantity } = req.body;
    if (quantity === undefined) return res.status(400).json({ message: 'quantity is required.' });

    const cart = await GuestCart.findOne({ sessionId });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    const item = cart.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ message: 'Cart item not found.' });

    if (Number(quantity) <= 0) {
      item.deleteOne();
    } else {
      item.quantity = Number(quantity);
    }

    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();
    res.json(cart.toObject({ virtuals: true }));
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Cart item not found.' });
    console.error('PATCH /guest-cart/items/:itemId error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /guest-cart/items/:itemId
 * Remove a specific item from the guest cart.
 */
router.delete('/items/:itemId', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const cart = await GuestCart.findOne({ sessionId });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    const item = cart.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ message: 'Cart item not found.' });

    item.deleteOne();
    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();
    res.json({ message: 'Item removed.', cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Cart item not found.' });
    console.error('DELETE /guest-cart/items/:itemId error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /guest-cart
 * Clear the entire guest cart.
 */
router.delete('/', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const cart = await GuestCart.findOne({ sessionId });
    if (!cart) return res.json({ message: 'Cart is already empty.' });

    cart.items = [];
    cart.couponCode = null;
    cart.discount = 0;
    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();

    res.json({ message: 'Cart cleared.' });
  } catch (err) {
    console.error('DELETE /guest-cart error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /guest-cart/coupon
 * Apply a coupon code to the guest cart.
 *
 * Body: { code }
 */
router.post('/coupon', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ message: 'Coupon code is required.' });

    const discount = MOCK_COUPONS[code.toUpperCase()];
    if (discount === undefined) {
      return res.status(400).json({ message: 'Invalid or expired coupon code.' });
    }

    const cart = await getOrCreateGuestCart(sessionId);
    cart.couponCode = code.toUpperCase();
    cart.discount = discount;
    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();

    res.json({ message: `Coupon applied. You save $${discount}.`, cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    console.error('POST /guest-cart/coupon error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /guest-cart/coupon
 * Remove the applied coupon from the guest cart.
 */
router.delete('/coupon', async (req, res) => {
  const sessionId = getSessionId(req, res);
  if (!sessionId) return;

  try {
    const cart = await GuestCart.findOne({ sessionId });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    cart.couponCode = null;
    cart.discount = 0;
    cart.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await cart.save();

    res.json({ message: 'Coupon removed.', cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    console.error('DELETE /guest-cart/coupon error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;
