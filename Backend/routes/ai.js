// routes/ai.js - AI-powered features using Google Gemini
const express = require('express');
const { getModel } = require('../utils/gemini');
const { aiLimiter } = require('../middleware/rateLimiters');
const Product = require('../models/Product');

const router = express.Router();

// Apply AI-specific rate limiter to all routes in this file
router.use(aiLimiter);

// ════════════════════════════════════════════════════════════════════════════════
// HELPER FUNCTIONS
// ════════════════════════════════════════════════════════════════════════════════

/**
 * Calls Gemini and returns the plain text response.
 * Throws an error if the API call fails.
 */
async function callGemini(prompt) {
  const model = getModel('gemini-1.5-flash');
  const result = await model.generateContent(prompt);
  const response = await result.response;
  return response.text().trim();
}

// ════════════════════════════════════════════════════════════════════════════════
// 1. AI PRODUCT DESCRIPTION GENERATOR
// ════════════════════════════════════════════════════════════════════════════════

/**
 * POST /ai/generate-description
 *
 * Generate a product description using Gemini AI.
 * Can operate in two modes:
 *   - Provide a productId  → fetches product details automatically from DB
 *   - Provide raw fields   → uses user-supplied data directly (no DB required)
 *
 * Body (raw mode):
 *   {
 *     "name": "Wireless Earbuds Pro",
 *     "category": "Electronics",
 *     "tags": ["bluetooth", "noise-cancelling", "wireless"],
 *     "price": 2999,
 *     "features": ["30hr battery", "Active Noise Cancellation", "IPX5"],
 *     "tone": "professional",          // optional: professional | casual | luxury | technical
 *     "length": "medium"               // optional: short | medium | long
 *   }
 *
 * Body (productId mode):
 *   {
 *     "productId": "664abc123...",
 *     "tone": "casual",
 *     "length": "short"
 *   }
 */
router.post('/generate-description', async (req, res) => {
  try {
    let { productId, name, category, tags, price, features, tone, length } = req.body;

    const VALID_TONES = ['professional', 'casual', 'luxury', 'technical'];
    const VALID_LENGTHS = ['short', 'medium', 'long'];

    const resolvedTone = VALID_TONES.includes(tone) ? tone : 'professional';
    const resolvedLength = VALID_LENGTHS.includes(length) ? length : 'medium';

    // ── Mode: productId supplied → fetch from DB ─────────────────────────────
    if (productId) {
      const product = await Product.findById(productId).populate('categoryId', 'name').lean();
      if (!product) return res.status(404).json({ message: 'Product not found.' });

      name = product.name;
      category = product.categoryId?.name || 'General';
      tags = product.tags || [];
      price = product.price;
      features = features || []; // user can still pass extra features
    }

    // ── Validation ───────────────────────────────────────────────────────────
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Product name is required.' });
    }

    // ── Build Prompt ─────────────────────────────────────────────────────────
    const lengthGuide = {
      short:  { target: '2-3 punchy sentences', wordCount: '40-65 words' },
      medium: { target: '1 rich paragraph',     wordCount: '90-130 words' },
      long:   { target: '2-3 full paragraphs',  wordCount: '190-260 words' },
    };

    // Tone-specific writing persona
    const tonePersona = {
      professional: 'a senior B2B copywriter who writes clear, credible, benefit-led copy that builds trust and drives conversions through logical appeal',
      casual:       'a friendly lifestyle blogger who writes warm, conversational copy using everyday language, light humour, and relatable scenarios',
      luxury:       'a high-end brand strategist who crafts aspirational, sensory-rich prose where every word evokes exclusivity, craftsmanship, and desire',
      technical:    'a product engineer turned copywriter who leads with precise specs, data-driven claims, and functional advantages for a knowledgeable audience',
    };

    // Psychological triggers per tone
    const toneTriggers = {
      professional: 'trust, reliability, efficiency, ROI, quality assurance',
      casual:       'fun, convenience, lifestyle fit, relatable pain points, everyday joy',
      luxury:       'exclusivity, sensory experience, heritage, prestige, desire',
      technical:    'accuracy, performance benchmarks, compatibility, specifications, durability',
    };

    const featureList = Array.isArray(features) && features.length > 0
      ? `\nKey Features / Specs:\n${features.map(f => `  * ${f}`).join('\n')}`
      : '';

    const tagList = Array.isArray(tags) && tags.length > 0
      ? `\nSEO Keywords (weave in naturally, do NOT list them): ${tags.join(', ')}`
      : '';

    const priceNote = price != null
      ? `\nPrice Positioning: Rs.${price} - frame the value so the price feels justified`
      : '';

    const lGuide = lengthGuide[resolvedLength];

    const prompt = `You are ${tonePersona[resolvedTone]}.

Your task: write a SINGLE product description for an Indian e-commerce store. Follow every instruction below precisely.

=== PRODUCT BRIEF ===
Product Name : ${name.trim()}
Category     : ${category || 'General'}${priceNote}${featureList}${tagList}

=== WRITING RULES ===
Tone          : ${resolvedTone} - lean into these psychological triggers: ${toneTriggers[resolvedTone]}
Format        : ${lGuide.target} | Target word count: ${lGuide.wordCount}
Structure     : flowing prose only - NO bullet points, NO headings, NO markdown symbols
Opening hook  : start with a customer-centric hook (vivid scenario, bold claim, or provocative question) - never open with the product name alone
Benefit focus : translate every feature into a tangible customer benefit; show HOW it improves the buyer's life
CTA           : end with a soft, natural call-to-action that matches the tone (e.g. "Order yours today." / "Treat yourself." / "See the difference.")
SEO           : embed any provided keywords naturally - they must flow, not feel stuffed
Avoid         : cliches like "perfect for", "state-of-the-art", "best-in-class", "game-changer", "revolutionary"
Output        : description text ONLY - no preamble, no labels, no extra commentary

=== INTERNAL REASONING (think before writing) ===
1. Who is the ideal buyer for this product?
2. What is their biggest pain point or desire?
3. How does this product solve it or fulfil it?
4. What is the single most compelling benefit to lead with?
Then write the description.

Write the product description now:`;

    const description = await callGemini(prompt);

    return res.json({
      success: true,
      productId: productId || null,
      inputs: { name, category, tags, price, features, tone: resolvedTone, length: resolvedLength },
      description,
    });

  } catch (err) {
    console.error('POST /ai/generate-description error:', err);

    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Product not found.' });
    }

    // Gemini API error detection
    if (err.status === 429) {
      return res.status(429).json({ message: 'Gemini API quota exceeded. Please try again later.' });
    }

    return res.status(500).json({ message: 'Failed to generate description. Please try again.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// 2. AI REVIEW SUMMARIZER
// ════════════════════════════════════════════════════════════════════════════════

/**
 * POST /ai/summarize-reviews
 *
 * Summarize a list of customer reviews for a product using Gemini AI.
 *
 * Body:
 *   {
 *     "productId": "664abc123...",       // optional — for context in response
 *     "productName": "Wireless Earbuds", // optional if productId provided
 *     "reviews": [
 *       { "rating": 5, "text": "Amazing sound quality!", "author": "Alice" },
 *       { "rating": 2, "text": "Battery died in a week.", "author": "Bob" },
 *       ...
 *     ],
 *     "language": "en"                   // optional: en | hi | etc.
 *   }
 *
 * Response:
 *   {
 *     "success": true,
 *     "productId": "...",
 *     "productName": "...",
 *     "reviewCount": 10,
 *     "averageRating": 4.1,
 *     "summary": {
 *       "overall": "Customers love the sound quality but report battery issues...",
 *       "pros": ["Excellent sound quality", "Comfortable fit", "Easy pairing"],
 *       "cons": ["Short battery life", "Flimsy charging case"],
 *       "verdict": "Recommended for audiophiles on a budget who prioritize sound over longevity."
 *     }
 *   }
 */
router.post('/summarize-reviews', async (req, res) => {
  try {
    let { productId, productName, reviews, language } = req.body;

    // ── Validation ───────────────────────────────────────────────────────────
    if (!Array.isArray(reviews) || reviews.length === 0) {
      return res.status(400).json({ message: 'reviews must be a non-empty array.' });
    }

    if (reviews.length > 200) {
      return res.status(400).json({ message: 'Maximum 200 reviews allowed per request.' });
    }

    // Validate each review object
    for (let i = 0; i < reviews.length; i++) {
      const r = reviews[i];
      if (!r.text || typeof r.text !== 'string' || !r.text.trim()) {
        return res.status(400).json({ message: `Review at index ${i} is missing a valid "text" field.` });
      }
      if (r.rating !== undefined && (isNaN(Number(r.rating)) || Number(r.rating) < 1 || Number(r.rating) > 5)) {
        return res.status(400).json({ message: `Review at index ${i} has an invalid rating (must be 1–5).` });
      }
    }

    // ── Fetch product name if productId provided ──────────────────────────────
    if (productId && !productName) {
      try {
        const product = await Product.findById(productId).select('name').lean();
        if (product) productName = product.name;
      } catch (_) {
        // Non-fatal: continue without product name
      }
    }

    // ── Build statistics ─────────────────────────────────────────────────────
    const reviewsWithRating = reviews.filter(r => r.rating !== undefined);
    const averageRating = reviewsWithRating.length > 0
      ? Math.round((reviewsWithRating.reduce((sum, r) => sum + Number(r.rating), 0) / reviewsWithRating.length) * 10) / 10
      : null;

    // ── Build review text for prompt (truncate to avoid token limits) ─────────
    const MAX_CHARS_PER_REVIEW = 300;
    const MAX_TOTAL_REVIEWS_IN_PROMPT = 50; // sample if > 50

    let reviewSample = reviews;
    if (reviews.length > MAX_TOTAL_REVIEWS_IN_PROMPT) {
      // Take first 25 and last 25 to capture recent + early reviews
      reviewSample = [
        ...reviews.slice(0, 25),
        ...reviews.slice(-25),
      ];
    }

    const reviewText = reviewSample.map((r, i) => {
      const rating = r.rating ? `[${r.rating}/5]` : '';
      const author = r.author ? ` — ${r.author}` : '';
      const text = r.text.trim().slice(0, MAX_CHARS_PER_REVIEW);
      return `${i + 1}. ${rating}${author}: "${text}"`;
    }).join('\n');

    // Rating distribution for richer prompt context
    const ratingBuckets = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviewsWithRating.forEach(r => {
      const bucket = Math.min(5, Math.max(1, Math.round(Number(r.rating))));
      ratingBuckets[bucket]++;
    });
    const ratingDistribution = reviewsWithRating.length > 0
      ? [5, 4, 3, 2, 1]
          .map(star => `  ${star} stars: ${ratingBuckets[star]} review${ratingBuckets[star] !== 1 ? 's' : ''}`)
          .join('\n')
      : null;

    const langNote = language && language !== 'en'
      ? `\nLanguage: Write ALL text fields in the JSON in "${language}" language.`
      : '';

    const prompt = `You are a senior UX researcher and product intelligence analyst for a top Indian e-commerce platform. Your job is to synthesise raw customer reviews into a structured, actionable insight report that helps future shoppers make confident purchase decisions.

=== PRODUCT CONTEXT ===
Product       : ${productName || 'Unknown Product'}
Total Reviews : ${reviews.length}${averageRating !== null ? `\nAverage Rating: ${averageRating}/5 stars` : ''}${ratingDistribution ? `\nRating Breakdown:\n${ratingDistribution}` : ''}${langNote}

=== CUSTOMER REVIEWS (${reviewSample.length} of ${reviews.length} analysed) ===
${reviewText}

=== ANALYSIS INSTRUCTIONS ===
Think step by step before producing JSON:
1. What is the dominant sentiment — overwhelmingly positive, mixed, or mostly negative?
2. What specific aspects do multiple reviewers praise? Use their own words where possible.
3. What specific complaints or issues appear repeatedly?
4. Who does this product clearly suit well, and who should avoid it?
5. Pick the single most impactful quote (verbatim or near-verbatim, max 20 words) that captures the essence of the experience.
6. On a scale of 0-100, how confidently would you recommend this product based solely on these reviews?
   Scoring guide: 90-100 = strongly recommend | 70-89 = recommend | 50-69 = mixed bag | below 50 = caution

=== OUTPUT FORMAT ===
Respond ONLY with a single valid JSON object. No markdown fences, no extra text, no comments.

{
  "overall": "<2-3 sentences capturing dominant sentiment, key themes, and any notable patterns>",
  "pros": ["<specific praised aspect 1>", "<specific praised aspect 2>", "<specific praised aspect 3>"],
  "cons": ["<specific criticised aspect 1>", "<specific criticised aspect 2>"],
  "bestFor": "<1 sentence: ideal buyer profile — who gets the most value from this product>",
  "avoid": "<1 sentence: who should NOT buy this — or null if no clear group>",
  "standoutQuote": "<most impactful verbatim or near-verbatim phrase from a review, max 20 words>",
  "purchaseConfidence": <integer 0-100>,
  "verdict": "<1-2 sentences: honest, actionable buying recommendation>"
}

=== STRICT RULES ===
- pros: 2-5 items, each phrased as a specific benefit — NOT vague like "good quality" or "nice product"
- cons: 1-4 items; use empty array [] only if truly no negatives exist across ALL reviews
- standoutQuote: must be grounded in actual review text — do NOT fabricate
- Do NOT invent any detail absent from the reviews provided
- Do NOT repeat the product name in every field
- Every string value must be properly JSON-escaped`;

    const rawText = await callGemini(prompt);

    // ── Parse Gemini JSON response ────────────────────────────────────────────
    let summary;
    try {
      // Strip any accidental markdown code fences from Gemini output
      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      summary = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('Failed to parse Gemini JSON response:', rawText);
      return res.status(500).json({
        message: 'AI returned an unexpected format. Please try again.',
        raw: rawText,
      });
    }

    // ── Validate summary shape ────────────────────────────────────────────────
    if (
      !summary.overall ||
      !Array.isArray(summary.pros) ||
      !summary.verdict ||
      !summary.bestFor ||
      summary.purchaseConfidence === undefined
    ) {
      return res.status(500).json({
        message: 'AI summary is incomplete. Please try again.',
        raw: summary,
      });
    }

    // Clamp purchaseConfidence to valid 0-100 range
    summary.purchaseConfidence = Math.min(100, Math.max(0, Math.round(Number(summary.purchaseConfidence) || 0)));

    return res.json({
      success: true,
      productId: productId || null,
      productName: productName || null,
      reviewCount: reviews.length,
      averageRating,
      ratingBreakdown: reviewsWithRating.length > 0 ? ratingBuckets : null,
      summary,
    });

  } catch (err) {
    console.error('POST /ai/summarize-reviews error:', err);

    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Product not found.' });
    }

    if (err.status === 429) {
      return res.status(429).json({ message: 'Gemini API quota exceeded. Please try again later.' });
    }

    return res.status(500).json({ message: 'Failed to summarize reviews. Please try again.' });
  }
});

// ════════════════════════════════════════════════════════════════════════════════
// 3. BATCH: Generate & save description directly to a product
// ════════════════════════════════════════════════════════════════════════════════

/**
 * POST /ai/products/:id/apply-description
 *
 * Generates a description for the product and saves it to the DB.
 * Uses the same parameters as /generate-description.
 *
 * Body: { tone?, length?, features? }
 */
router.post('/products/:id/apply-description', async (req, res) => {
  try {
    const { tone, length, features } = req.body;

    const product = await Product.findById(req.params.id).populate('categoryId', 'name');
    if (!product) return res.status(404).json({ message: 'Product not found.' });

    const VALID_TONES = ['professional', 'casual', 'luxury', 'technical'];
    const VALID_LENGTHS = ['short', 'medium', 'long'];
    const resolvedTone = VALID_TONES.includes(tone) ? tone : 'professional';
    const resolvedLength = VALID_LENGTHS.includes(length) ? length : 'medium';

    const lengthGuide = {
      short:  { target: '2-3 punchy sentences', wordCount: '40-65 words' },
      medium: { target: '1 rich paragraph',     wordCount: '90-130 words' },
      long:   { target: '2-3 full paragraphs',  wordCount: '190-260 words' },
    };

    const tonePersona = {
      professional: 'a senior B2B copywriter who writes clear, credible, benefit-led copy that builds trust and drives conversions through logical appeal',
      casual:       'a friendly lifestyle blogger who writes warm, conversational copy using everyday language, light humour, and relatable scenarios',
      luxury:       'a high-end brand strategist who crafts aspirational, sensory-rich prose where every word evokes exclusivity, craftsmanship, and desire',
      technical:    'a product engineer turned copywriter who leads with precise specs, data-driven claims, and functional advantages for a knowledgeable audience',
    };

    const toneTriggers = {
      professional: 'trust, reliability, efficiency, ROI, quality assurance',
      casual:       'fun, convenience, lifestyle fit, relatable pain points, everyday joy',
      luxury:       'exclusivity, sensory experience, heritage, prestige, desire',
      technical:    'accuracy, performance benchmarks, compatibility, specifications, durability',
    };

    const featureList = Array.isArray(features) && features.length > 0
      ? `\nKey Features / Specs:\n${features.map(f => `  * ${f}`).join('\n')}`
      : '';

    const tagList = product.tags?.length > 0
      ? `\nSEO Keywords (weave in naturally, do NOT list them): ${product.tags.join(', ')}`
      : '';

    const lGuide = lengthGuide[resolvedLength];

    const prompt = `You are ${tonePersona[resolvedTone]}.

Your task: write a SINGLE product description for an Indian e-commerce store. Follow every instruction below precisely.

=== PRODUCT BRIEF ===
Product Name : ${product.name}
Category     : ${product.categoryId?.name || 'General'}
Price        : Rs.${product.price} - frame the value so the price feels justified${featureList}${tagList}

=== WRITING RULES ===
Tone          : ${resolvedTone} - lean into these psychological triggers: ${toneTriggers[resolvedTone]}
Format        : ${lGuide.target} | Target word count: ${lGuide.wordCount}
Structure     : flowing prose only - NO bullet points, NO headings, NO markdown symbols
Opening hook  : start with a customer-centric hook (vivid scenario, bold claim, or provocative question) - never open with the product name alone
Benefit focus : translate every feature into a tangible customer benefit; show HOW it improves the buyer's life
CTA           : end with a soft, natural call-to-action that matches the tone
SEO           : embed any provided keywords naturally - they must flow, not feel stuffed
Avoid         : cliches like "perfect for", "state-of-the-art", "best-in-class", "game-changer", "revolutionary"
Output        : description text ONLY - no preamble, no labels, no extra commentary

=== INTERNAL REASONING (think before writing) ===
1. Who is the ideal buyer for this product?
2. What is their biggest pain point or desire?
3. How does this product solve it or fulfil it?
4. What is the single most compelling benefit to lead with?
Then write the description.

Write the product description now:`;

    const description = await callGemini(prompt);

    product.description = description;
    await product.save();

    return res.json({
      success: true,
      productId: product._id,
      productName: product.name,
      description,
      message: 'Description generated and saved to product successfully.',
    });

  } catch (err) {
    console.error('POST /ai/products/:id/apply-description error:', err);

    if (err.name === 'CastError') {
      return res.status(404).json({ message: 'Product not found.' });
    }
    if (err.status === 429) {
      return res.status(429).json({ message: 'Gemini API quota exceeded. Please try again later.' });
    }
    return res.status(500).json({ message: 'Failed to generate and apply description. Please try again.' });
  }
});

module.exports = router;
