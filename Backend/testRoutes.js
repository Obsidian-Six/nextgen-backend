// testRoutes.js – quick sanity‑check for AI and Review endpoints
// Run with: node testRoutes.js
// Requires a running backend on http://localhost:3000 and a valid GEMINI_API_KEY in .env

// const fetch = require('node-fetch'); // not needed in Node >=18

(async () => {
  const base = 'http://localhost:3000';
  const rand = Math.random().toString(36).substring(2, 10);
  const testUser = { email: `test_${rand}@example.com`, password: 'Test1234!' };

  console.log('🪄 Registering test user…');
  let res = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(testUser),
  });
  if (res.status === 409) {
    console.log('User already exists, proceeding to login…');
  } else if (!res.ok) {
    console.error('Register failed:', await res.text());
    return;
  }

  console.log('🔐 Logging in…');
  res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(testUser),
  });
  if (!res.ok) { console.error('Login failed:', await res.text()); return; }
  const { token } = await res.json();
  const authHeader = { Authorization: `Bearer ${token}` };

  // ---------------------------------------------------------------------
  // 1️⃣ Grab a product ID (assumes at least one product already exists)
  // ---------------------------------------------------------------------
  console.log('📦 Fetching a product…');
  res = await fetch(`${base}/products?limit=1`);
  if (!res.ok) { console.error('Fetching product failed:', await res.text()); return; }
  const { data: products } = await res.json();
  if (!products || !products.length) { console.error('No products found – cannot test review routes.'); return; }
  const productId = products[0]._id;
  console.log('✅ Using productId =', productId);

  // ---------------------------------------------------------------------
  // 2️⃣ AI – generate product description
  // ---------------------------------------------------------------------
  console.log('🧠 Testing AI description generation…');
  const descPayload = {
    productName: products[0].name || 'Test Product',
    description: products[0].shortDescription || 'A great product.',
    tone: 'enthusiastic',
    length: 'short',
  };
  res = await fetch(`${base}/ai/generate-description`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(descPayload),
  });
  const genDesc = await res.json();
  console.log('AI description response status:', res.status);
  console.log('Response body:', JSON.stringify(genDesc, null, 2));

  // ---------------------------------------------------------------------
  // 3️⃣ AI – summarize reviews (static sample payload)
  // ---------------------------------------------------------------------
  console.log('🧩 Testing AI review summarizer…');
  const sampleReviews = [
    { rating: 5, body: 'Absolutely love it! Works like a charm.', isVerifiedPurchase: true },
    { rating: 4, body: 'Very good, but the packaging could be better.', isVerifiedPurchase: true },
    { rating: 2, body: 'Not what I expected, a bit cheap.', isVerifiedPurchase: false },
  ];
  res = await fetch(`${base}/ai/summarize-reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify({ reviews: sampleReviews, language: 'en' }),
  });
  const sumResp = await res.json();
  console.log('Summarizer status:', res.status);
  console.log('Summarizer response:', JSON.stringify(sumResp, null, 2));

  // ---------------------------------------------------------------------
  // 4️⃣ Review – create a new review for the product
  // ---------------------------------------------------------------------
  console.log('✍️ Creating a review…');
  const newReview = { rating: 5, title: 'Fantastic!', body: 'I never knew I needed this until now.', orderId: null };
  res = await fetch(`${base}/products/${productId}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader },
    body: JSON.stringify(newReview),
  });
  const created = await res.json();
  console.log('Create review status:', res.status);
  console.log('Created review:', created);
  const reviewId = created._id || created.reviewId;
  if (!reviewId) { console.error('No review ID returned – cannot continue tests.'); return; }

  // ---------------------------------------------------------------------
  // 5️⃣ Review – fetch own review
  // ---------------------------------------------------------------------
  console.log('🔎 Fetching own review…');
  res = await fetch(`${base}/products/${productId}/reviews/my`, {
    method: 'GET',
    headers: authHeader,
  });
  console.log('My review status:', res.status, await res.json());

  // ---------------------------------------------------------------------
  // 6️⃣ Review – list public reviews (should include the one we just added after moderation)
  // ---------------------------------------------------------------------
  console.log('📃 Listing public reviews…');
  res = await fetch(`${base}/products/${productId}/reviews?limit=5`);
  console.log('List status:', res.status, await res.json());

  // ---------------------------------------------------------------------
  // 7️⃣ Review – delete the review (cleanup)
  // ---------------------------------------------------------------------
  console.log('🗑️ Deleting the review…');
  res = await fetch(`${base}/products/${productId}/reviews/${reviewId}`, {
    method: 'DELETE',
    headers: authHeader,
  });
  console.log('Delete status:', res.status, await res.json());

  console.log('✅ All tests completed.');
})();
