# 🚀 Obsidian NextGen Backend API Documentation

Welcome to the Obsidian NextGen Backend API documentation! This guide provides a comprehensive overview of all the available RESTful endpoints in the system, organized by their core domains.

Our API powers the e-commerce storefront, user accounts, shopping cart features, checkout processes, AI integrations, and a robust Admin dashboard.

---

## 📚 Table of Contents

- [🔐 Authentication & Profile](#-authentication--profile)
- [🛍️ Products Catalog](#️-products-catalog)
- [📁 Categories](#-categories)
- [🛒 Cart & Checkout](#-cart--checkout)
- [📦 Orders](#-orders)
- [⭐ Reviews](#-reviews)
- [🤖 AI Integrations](#-ai-integrations)
- [🛡️ Admin Dashboard](#️-admin-dashboard)

---

## 🔐 Authentication & Profile

Handles user registration, login, and profile retrieval. It supports both traditional email/password and third-party Google authentication.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/auth/register` | Register a new user account with an email and password. |
| `POST` | `/auth/login` | Authenticate an existing user and return an access token (JWT). |
| `POST` | `/auth/google` | Authenticate or register a user using Google OAuth credentials. |
| `GET`  | `/profile` | Fetch the currently authenticated user's profile information. |

---

## 🛍️ Products Catalog

Manages the core product listings, including details, variants, inventory/stock statuses, and product images.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/products` | Retrieve a paginated list of all products (supports filtering, sorting, and search). |
| `GET` | `/products/:id` | Fetch detailed information for a specific product by its ID. |
| `POST` | `/products` | Create a new product. |
| `PUT` | `/products/:id` | Update an existing product's general details. |
| `DELETE` | `/products/:id` | Soft-delete or remove a product from the catalog. |
| `GET` | `/products/:id/variants` | Retrieve all variants (e.g., sizes, colors) for a given product. |
| `POST` | `/products/:id/variants` | Add a new variant to a product. |
| `PUT` | `/products/:id/variants/:variantId` | Update details of a specific product variant. |
| `DELETE` | `/products/:id/variants/:variantId`| Remove a specific variant from a product. |
| `GET` | `/products/:id/images` | Fetch all images associated with a product. |
| `PUT` | `/products/:id/images/:imageId` | Update details or metadata for a specific product image. |
| `DELETE` | `/products/:id/images/:imageId` | Delete a specific product image. |
| `PUT` | `/products/:id/images/reorder` | Update the display order of the product's images. |
| `GET` | `/products/:id/stock-status` | Get the overall stock availability status for a product. |
| `GET` | `/products/:id/variants/:variantOptionId/stock` | Check the exact stock level for a specific product variant. |
| `POST` | `/products/:id/check-stock` | Verify if a requested quantity is available in stock before adding to cart. |

---

## 📁 Categories

APIs for managing the product category hierarchy.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/categories` | Retrieve all categories. Often used for navigation menus. |
| `GET` | `/categories/:id` | Fetch details of a specific category, including its subcategories if any. |
| `POST` | `/categories` | Create a new product category. |
| `PUT` | `/categories/:id` | Update an existing category (e.g., name, description, parent category). |
| `DELETE` | `/categories/:id` | Delete a category. |

---

## 🛒 Cart & Checkout

Handles the shopping cart lifecycle for both authenticated users (`/cart`) and unauthenticated visitors (`/guest-cart`).

### Authenticated Cart (`/cart`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/cart` | Retrieve the authenticated user's active shopping cart. |
| `POST` | `/cart/items` | Add a new product or variant to the cart. |
| `PATCH`| `/cart/items/:itemId` | Update the quantity of a specific item in the cart. |
| `DELETE`| `/cart/items/:itemId` | Remove an item entirely from the cart. |
| `DELETE`| `/cart` | Clear all items from the cart. |
| `POST` | `/cart/coupon` | Apply a discount coupon to the cart. |
| `DELETE`| `/cart/coupon` | Remove an applied coupon from the cart. |
| `POST` | `/cart/merge` | Merge a guest cart into the user's cart upon login. |

### Guest Cart (`/guest-cart`)
Provides identical core functionality for visitors without accounts (relies on session/local storage syncing).
* Supports `GET /guest-cart`, `POST /guest-cart/items`, `PATCH /guest-cart/items/:itemId`, `DELETE /guest-cart/items/:itemId`, `DELETE /guest-cart`, `POST /guest-cart/coupon`, and `DELETE /guest-cart/coupon`.

---

## 📦 Orders

Manages the order placement, payment verification, and tracking workflows.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/orders/checkout` | Process checkout for an authenticated user and create an order. |
| `POST` | `/orders/guest-checkout` | Process checkout for a guest user. |
| `POST` | `/orders/verify-payment` | Webhook or client verification endpoint to confirm payment success. |
| `GET` | `/orders` | Retrieve a history of orders for the authenticated user. |
| `GET` | `/orders/track` | Track the status of a specific order (often used by guests with order ID + email). |
| `GET` | `/orders/:id` | Fetch detailed information and receipt for a specific order. |
| `POST` | `/orders/:id/cancel` | Request a cancellation for an order (if eligible based on its current status). |
| `GET` | `/orders/admin/all` | (Admin) Fetch all system orders. _Note: Deprecated in favor of `/admin/orders`._ |
| `PATCH`| `/orders/admin/:id/status` | (Admin) Update an order's status (e.g., shipped, delivered). _Note: Deprecated in favor of `/admin/orders`._ |

---

## ⭐ Reviews

Customer feedback, ratings, and moderation endpoints. Note that reviews are nested under specific products: `/products/:productId/reviews`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Fetch all approved reviews for the specific product. |
| `GET` | `/stats` | Get aggregated review statistics (average rating, count by stars) for the product. |
| `GET` | `/my` | Retrieve the authenticated user's review for this product, if it exists. |
| `GET` | `/:reviewId` | Fetch a specific review by its ID. |
| `POST` | `/` | Submit a new review and rating for the product. |
| `PUT` | `/:reviewId` | Update an existing review written by the authenticated user. |
| `DELETE`| `/:reviewId` | Delete the user's own review. |
| `POST` | `/:reviewId/helpful` | Mark a review as "helpful" (upvote). |
| `POST` | `/:reviewId/report` | Report a review for inappropriate content or spam. |
| `GET` | `/admin/all` | (Admin) Fetch all reviews (including pending/flagged) for moderation. |
| `PATCH`| `/admin/:reviewId/moderate` | (Admin) Approve, reject, or flag a specific review. |
| `DELETE`| `/admin/:reviewId` | (Admin) Delete a review entirely from the system. |

---

## 🤖 AI Integrations

Cutting-edge AI-powered endpoints designed to automate admin workflows and enhance product presentation.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/ai/generate-description` | Provide basic product specs, and the AI generates a rich, SEO-friendly product description. |
| `POST` | `/ai/summarize-reviews` | Analyzes all reviews for a product and returns a concise summary of pros and cons. |
| `POST` | `/ai/products/:id/apply-description` | Generates and directly applies an AI-written description to the specified product in the database. |

---

## 🛡️ Admin Dashboard

A dedicated, locked-down suite of APIs mounted at `/admin` specifically for store administrators and staff. **All routes here require Admin privileges.**

### 📊 Dashboard Analytics (`/admin/dashboard`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/stats` | Fetch high-level KPIs (total sales, active users, total orders). |
| `GET` | `/revenue` | Retrieve revenue data formatted for charts (e.g., daily/monthly revenue). |
| `GET` | `/recent-orders` | Fetch a quick list of the most recently placed orders. |
| `GET` | `/top-products` | Identify the highest-grossing or most-sold products over a time period. |

### 👥 User Management (`/admin/users`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | List all registered users in the system. |
| `GET` | `/:id` | Fetch detailed information, including order history, for a specific user. |
| `PATCH`| `/:id/role` | Promote or demote a user's role (e.g., Customer to Admin). |
| `DELETE`| `/:id` | Ban or delete a user account. |

### 📦 Order Management (`/admin/orders`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | List and filter all orders across the entire store. |
| `GET` | `/:id` | View detailed order information, payment details, and shipping addresses. |
| `PATCH`| `/:id/status` | Advance the order fulfillment lifecycle (Processing -> Shipped -> Delivered). |
| `DELETE`| `/:id` | Cancel or delete an order from the system entirely. |

### 🛍️ Product Management (`/admin/products`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | List all products with advanced admin filtering (including hidden/draft products). |
| `POST` | `/` | Create a new product. |
| `PATCH`| `/:id/status` | Quickly toggle a product's visibility (e.g., Draft vs Published). |
| `PUT` | `/:id` | Deep update of product details. |
| `DELETE`| `/:id` | Delete a product. |
| `POST` | `/:id/variants` | Add new variants to an existing product. |
| `PUT` | `/:id/variants/:variantId` | Update variant details (price, SKU, stock). |
| `DELETE`| `/:id/variants/:variantId` | Delete a variant. |
| `PUT` | `/:id/images/:imageId` | Update product image metadata. |
| `DELETE`| `/:id/images/:imageId` | Remove an image from a product. |
| `PUT` | `/:id/images/reorder` | Update the display sorting of product images. |

### 📁 Category Management (`/admin/categories`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | List all categories. |
| `POST` | `/` | Create a new category. |
| `PUT` | `/:id` | Update an existing category. |
| `DELETE`| `/:id` | Delete a category. |

---

*📝 Note: All endpoints expect and return JSON payloads unless otherwise specified. Authentication is handled via Bearer tokens (JWT) passed in the `Authorization` header.*
