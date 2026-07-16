// routes/cart.js - Shopping cart routes (authenticated)
const express = require('express');
const UserCart = require('../models/UserCart');
const GuestCart = require('../models/GuestCart');
const Product = require('../models/Product');
const authenticate = require('../middleware/authenticate');

const router = express.Router();

// All cart routes require a logged-in user
router.use(authenticate);

// ─────────────────────────────────────────────────────────────────────────────
// Helper: get or create the user's cart
// ─────────────────────────────────────────────────────────────────────────────
async function getOrCreateCart(userId) {
  let cart = await UserCart.findOne({ userId });
  if (!cart) cart = await UserCart.create({ userId, items: [] });
  return cart;
}

router.get('/', async (req, res) => {
  try {
    const cart = await UserCart.findOne({ userId: req.user.id })
      .populate('items.productId', 'name sku status stock images')
      .lean({ virtuals: true });

    if (!cart) return res.json({ items: [], itemCount: 0, subtotal: 0, total: 0 });
    res.json(cart);
  } catch (err) {
    console.error('GET /cart error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /cart/items
 * Add a product to cart (or increase quantity if already present).
 *
 * Body:
 *   productId   - required
 *   quantity    - optional, default 1
 *   variantId   - optional
 *   variantLabel - optional  e.g. "Size: L"
 */
router.post('/items', async (req, res) => {
  try {
    const { productId, quantity = 1, variantId = null, variantLabel = '' } = req.body;

    if (!productId) return res.status(400).json({ message: 'productId is required.' });
    if (Number(quantity) < 1) return res.status(400).json({ message: 'Quantity must be at least 1.' });

    // Validate product exists and is active
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: 'Product not found.' });
    if (product.status !== 'active') return res.status(400).json({ message: 'Product is not available.' });

    // Optional: check stock
    if (product.stock !== undefined && product.stock < Number(quantity)) {
      return res.status(400).json({ message: `Only ${product.stock} units available.` });
    }

    const cart = await getOrCreateCart(req.user.id);

    // Check if same product+variant already in cart
    const existingIdx = cart.items.findIndex(
      item =>
        item.productId.toString() === productId &&
        (item.variantId ? item.variantId.toString() : null) === (variantId || null)
    );

    if (existingIdx > -1) {
      // Increase quantity
      cart.items[existingIdx].quantity += Number(quantity);
    } else {
      // Determine price (variant option price overrides product price if available)
      let unitPrice = product.price;
      if (variantId) {
        for (const v of product.variants) {
          const opt = v.options.id ? v.options.id(variantId) : null;
          if (opt && opt.price != null) { unitPrice = opt.price; break; }
        }
      }

      // Get primary image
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

    await cart.save();

    // Return updated cart with virtuals
    const updated = cart.toObject({ virtuals: true });
    res.status(201).json(updated);
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Product not found.' });
    console.error('POST /cart/items error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * PATCH /cart/items/:itemId
 * Update quantity of a specific cart item.
 *
 * Body: { quantity }  — set to 0 to remove the item
 */
router.patch('/items/:itemId', async (req, res) => {
  try {
    const { quantity } = req.body;
    if (quantity === undefined) return res.status(400).json({ message: 'quantity is required.' });

    const cart = await UserCart.findOne({ userId: req.user.id });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    const item = cart.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ message: 'Cart item not found.' });

    if (Number(quantity) <= 0) {
      item.deleteOne();
    } else {
      item.quantity = Number(quantity);
    }

    await cart.save();
    res.json(cart.toObject({ virtuals: true }));
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Cart item not found.' });
    console.error('PATCH /cart/items/:itemId error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /cart/items/:itemId
 * Remove a specific item from the cart.
 */
router.delete('/items/:itemId', async (req, res) => {
  try {
    const cart = await UserCart.findOne({ userId: req.user.id });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    const item = cart.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ message: 'Cart item not found.' });

    item.deleteOne();
    await cart.save();
    res.json({ message: 'Item removed.', cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ message: 'Cart item not found.' });
    console.error('DELETE /cart/items/:itemId error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /cart
 * Clear the entire cart.
 */
router.delete('/', async (req, res) => {
  try {
    const cart = await UserCart.findOne({ userId: req.user.id });
    if (!cart) return res.json({ message: 'Cart is already empty.' });

    cart.items = [];
    cart.couponCode = null;
    cart.discount = 0;
    await cart.save();

    res.json({ message: 'Cart cleared.' });
  } catch (err) {
    console.error('DELETE /cart error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /cart/coupon
 * Apply a coupon code (stub — plug in your coupon logic here).
 *
 * Body: { code }
 */
router.post('/coupon', async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ message: 'Coupon code is required.' });

    // ── Plug in real coupon validation logic here ──
    // Example: look up coupon in DB, check expiry, usage limits, etc.
    const MOCK_COUPONS = {
      SAVE10: 10,
      SAVE50: 50,
    };

    const discount = MOCK_COUPONS[code.toUpperCase()];
    if (discount === undefined) {
      return res.status(400).json({ message: 'Invalid or expired coupon code.' });
    }

    const cart = await getOrCreateCart(req.user.id);
    cart.couponCode = code.toUpperCase();
    cart.discount = discount;
    await cart.save();

    res.json({ message: `Coupon applied. You save $${discount}.`, cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    console.error('POST /cart/coupon error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * DELETE /cart/coupon
 * Remove applied coupon.
 */
router.delete('/coupon', async (req, res) => {
  try {
    const cart = await UserCart.findOne({ userId: req.user.id });
    if (!cart) return res.status(404).json({ message: 'Cart not found.' });

    cart.couponCode = null;
    cart.discount = 0;
    await cart.save();

    res.json({ message: 'Coupon removed.', cart: cart.toObject({ virtuals: true }) });
  } catch (err) {
    console.error('DELETE /cart/coupon error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

/**
 * POST /cart/merge
 * Merge a guest cart into the authenticated user's cart.
 * Called immediately after login.
 *
 * Headers:
 *   Authorization : Bearer <jwt>
 *   X-Session-Id  : <guest-session-uuid>
 *
 * Behaviour:
 *   • For each guest item, stock is re-validated against the current DB value.
 *   • If the same product+variant already exists in the user cart, quantities
 *     are summed (capped at available stock).
 *   • Items that fail stock validation are skipped and reported in the response.
 *   • After merge the guest cart is deleted.
 *   • The guest coupon is transferred only if the user cart has no active coupon.
 */
router.post('/merge', async (req, res) => {
  try {
    const sessionId = (req.headers['x-session-id'] || '').trim();
    if (!sessionId) {
      return res.status(400).json({ message: 'X-Session-Id header is required.' });
    }

    // Fetch both carts
    const [guestCart, userCart] = await Promise.all([
      GuestCart.findOne({ sessionId }),
      getOrCreateCart(req.user.id),
    ]);

    if (!guestCart || guestCart.items.length === 0) {
      return res.json({ message: 'Guest cart is empty — nothing to merge.', cart: userCart.toObject({ virtuals: true }) });
    }

    const skipped = []; // items skipped due to stock issues

    for (const guestItem of guestCart.items) {
      // Re-validate stock at merge time
      const product = await Product.findById(guestItem.productId);
      if (!product || product.status !== 'active') {
        skipped.push({ name: guestItem.name, reason: 'Product no longer available.' });
        continue;
      }

      const existingIdx = userCart.items.findIndex(
        item =>
          item.productId.toString() === guestItem.productId.toString() &&
          (item.variantId ? item.variantId.toString() : null) ===
            (guestItem.variantId ? guestItem.variantId.toString() : null)
      );

      if (existingIdx > -1) {
        // Sum quantities, cap at available stock
        const desiredQty = userCart.items[existingIdx].quantity + guestItem.quantity;
        const availableStock = product.stock != null ? product.stock : Infinity;

        if (availableStock <= 0) {
          skipped.push({ name: guestItem.name, reason: 'Out of stock.' });
          continue;
        }

        userCart.items[existingIdx].quantity = Math.min(desiredQty, availableStock);
        if (desiredQty > availableStock) {
          skipped.push({
            name: guestItem.name,
            reason: `Quantity capped at ${availableStock} (stock limit).`,
          });
        }
      } else {
        // New item — validate stock
        const availableStock = product.stock != null ? product.stock : Infinity;
        if (availableStock <= 0) {
          skipped.push({ name: guestItem.name, reason: 'Out of stock.' });
          continue;
        }

        const qty = Math.min(guestItem.quantity, availableStock);
        userCart.items.push({
          productId: guestItem.productId,
          variantId: guestItem.variantId || null,
          variantLabel: guestItem.variantLabel,
          quantity: qty,
          unitPrice: guestItem.unitPrice,
          name: guestItem.name,
          sku: guestItem.sku,
          image: guestItem.image,
        });

        if (guestItem.quantity > availableStock) {
          skipped.push({
            name: guestItem.name,
            reason: `Quantity capped at ${availableStock} (stock limit).`,
          });
        }
      }
    }

    // Transfer coupon from guest cart if user cart has no active coupon
    if (guestCart.couponCode && !userCart.couponCode) {
      userCart.couponCode = guestCart.couponCode;
      userCart.discount = guestCart.discount;
    }

    await userCart.save();

    // Delete guest cart after successful merge
    await GuestCart.deleteOne({ sessionId });

    res.json({
      message: 'Guest cart merged successfully.',
      skipped,
      cart: userCart.toObject({ virtuals: true }),
    });
  } catch (err) {
    console.error('POST /cart/merge error:', err);
    res.status(500).json({ message: 'Internal server error.' });
  }
});

module.exports = router;

