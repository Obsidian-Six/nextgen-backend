// routes/admin/index.js - Centralized router for admin operations
const express = require('express');
const requireAdmin = require('../../middleware/requireAdmin');
const dashboardRouter = require('./dashboard');
const usersRouter = require('./users');
const ordersRouter = require('./orders');
const productsRouter = require('./products');
const categoriesRouter = require('./categories');

const router = express.Router();

// Apply requireAdmin to lock down all routes under /admin
router.use(requireAdmin);

// Mount sub-routers
router.use('/dashboard', dashboardRouter);
router.use('/users', usersRouter);
router.use('/orders', ordersRouter);
router.use('/products', productsRouter);
router.use('/categories', categoriesRouter);

module.exports = router;
