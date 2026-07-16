// server.js - Main entry point
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const connectDB = require('./config/db');
const { globalLimiter } = require('./middleware/rateLimiters');

// Connect to MongoDB
connectDB();

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

// Global middleware
app.use(helmet());
app.use(globalLimiter);
app.use(cors());
app.use(express.json());

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const authRouter = require('./routes/auth');
const profileRouter = require('./routes/profile');
const productsRouter = require('./routes/products');
const categoriesRouter = require('./routes/categories');
const cartRouter = require('./routes/cart');
const guestCartRouter = require('./routes/guestCart');
const ordersRouter = require('./routes/orders');
const adminRouter = require('./routes/admin');
const aiRouter      = require('./routes/ai');
const reviewsRouter = require('./routes/reviews');

app.use('/auth', authRouter);
app.use('/', profileRouter);
app.use('/products', productsRouter);
app.use('/categories', categoriesRouter);
app.use('/cart', cartRouter);           
app.use('/guest-cart', guestCartRouter); 
app.use('/orders', ordersRouter); 
app.use('/admin', adminRouter);
app.use('/ai', aiRouter);

// Reviews are nested under products: /products/:productId/reviews
app.use('/products/:productId/reviews', reviewsRouter);


app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log(`Uploads served at  http://localhost:${PORT}/uploads`);
});
