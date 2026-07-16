// config/db.js - MongoDB connection via Mongoose
const mongoose = require('mongoose');

const connectDB = async () => {
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/obsidian_nextgen';
  try {
    await mongoose.connect(uri);
    console.log(`[MongoDB] Connected → ${uri}`);
  } catch (err) {
    console.error('[MongoDB] Connection error:', err.message);
    process.exit(1);
  }
};

module.exports = connectDB;
