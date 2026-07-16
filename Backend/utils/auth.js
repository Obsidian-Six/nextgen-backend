// utils/auth.js - shared authentication utilities
const { OAuth2Client } = require('google-auth-library');
const jwt = require('jsonwebtoken');

// JWT secret (use env var in production)
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey';

// Google OAuth client (client ID from env)
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

function generateToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '2h' });
}

module.exports = { JWT_SECRET, googleClient, generateToken };
