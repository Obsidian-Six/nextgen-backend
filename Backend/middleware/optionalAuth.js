// middleware/optionalAuth.js
// Soft JWT check — does NOT reject unauthenticated requests.
// Sets req.user = decoded payload if a valid Bearer token is present,
// otherwise sets req.user = null and continues.
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../utils/auth');

function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(authHeader.slice(7), JWT_SECRET);
    } catch {
      req.user = null; // expired / invalid token — treat as guest
    }
  } else {
    req.user = null;
  }
  next();
}

module.exports = optionalAuth;
