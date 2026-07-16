// middleware/requireAdmin.js - Combined JWT auth + admin role guard
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../utils/auth');
const User = require('../models/User');

/**
 * Middleware that:
 *  1. Verifies the Bearer JWT in the Authorization header (same as authenticate.js)
 *  2. Checks that the resolved user has role === 'admin'
 *
 * Attach this to any route that must be admin-only.
 * On success, req.user is populated with the decoded JWT payload.
 */
async function requireAdmin(req, res, next) {
  // ── Step 1: Verify JWT ─────────────────────────────────────────────────────
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authorization token required.' });
  }

  const token = authHeader.slice(7);
  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }

  // ── Step 2: Verify admin role ──────────────────────────────────────────────
  try {
    const user = await User.findById(decoded.id).select('role email');
    if (!user) {
      return res.status(401).json({ message: 'User not found.' });
    }
    if (user.role !== 'admin') {
      return res.status(403).json({ message: 'Forbidden: Admin access required.' });
    }

    // Attach decoded payload + live role to request
    req.user = { ...decoded, role: user.role, email: user.email };
    next();
  } catch (err) {
    console.error('requireAdmin middleware error:', err);
    res.status(500).json({ message: 'Internal server error during authorization.' });
  }
}

module.exports = requireAdmin;
