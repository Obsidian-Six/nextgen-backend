// utils/gemini.js - Google Gemini AI client initializer
const { GoogleGenerativeAI } = require('@google/generative-ai');

if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is not set in environment variables.');
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

/**
 * Returns a configured Gemini generative model instance.
 * @param {string} modelName - e.g. 'gemini-1.5-flash'
 */
function getModel(modelName = 'gemini-1.5-flash') {
  return genAI.getGenerativeModel({ model: modelName });
}

module.exports = { getModel };
