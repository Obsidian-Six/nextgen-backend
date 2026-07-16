// utils/email.js - Nodemailer configuration and email templates
const nodemailer = require('nodemailer');

// Initialize transporter
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true, // true for 465, false for other ports
  auth: {
    user: process.env.SMTP_EMAIL,
    pass: process.env.SMTP_PASS,
  },
});

// Verify SMTP connection on startup
transporter.verify((error, success) => {
  if (error) {
    console.error('SMTP Transporter Connection Error:', error.message);
  } else {
    console.log('SMTP Server is ready to send notifications');
  }
});

/**
 * Base HTML Template wrapper to maintain brand styling consistency.
 */
function getHtmlTemplate(title, bodyContent) {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: #0b0b0f;
      color: #e4e4e7;
      margin: 0;
      padding: 0;
      -webkit-font-smoothing: antialiased;
    }
    .wrapper {
      width: 100%;
      background-color: #0b0b0f;
      padding: 40px 0;
    }
    .container {
      max-width: 600px;
      margin: 0 auto;
      background-color: #121216;
      border: 1px solid #27272a;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
    }
    .header {
      background: linear-gradient(135deg, #1e1b4b 0%, #311042 100%);
      padding: 35px 30px;
      text-align: center;
      border-bottom: 1px solid #27272a;
    }
    .logo {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: 2px;
      color: #ffffff;
      text-transform: uppercase;
      margin: 0;
    }
    .logo span {
      color: #a78bfa;
    }
    .content {
      padding: 35px 30px;
    }
    .footer {
      background-color: #0e0e11;
      padding: 24px 30px;
      text-align: center;
      border-top: 1px solid #27272a;
      font-size: 12px;
      color: #71717a;
      line-height: 1.5;
    }
    .footer p {
      margin: 0 0 8px 0;
    }
    .footer p:last-child {
      margin: 0;
    }
    h1 {
      font-size: 22px;
      color: #ffffff;
      margin-top: 0;
      margin-bottom: 15px;
      font-weight: 700;
    }
    p {
      line-height: 1.6;
      color: #a1a1aa;
      margin: 0 0 20px 0;
      font-size: 15px;
    }
    .badge {
      display: inline-block;
      padding: 6px 14px;
      background-color: #2e1065;
      color: #d8b4fe;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 20px;
    }
    .badge-status {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
    }
    .status-processing { background-color: #1e1b4b; color: #a5b4fc; }
    .status-shipped { background-color: #064e3b; color: #6ee7b7; }
    .status-delivered { background-color: #14532d; color: #86efac; }
    .status-cancelled { background-color: #7f1d1d; color: #fca5a5; }
    .status-pending { background-color: #78350f; color: #fde047; }
    
    .table-container {
      margin-top: 25px;
      border: 1px solid #27272a;
      border-radius: 10px;
      overflow: hidden;
      background-color: #18181b;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      background-color: #1c1c20;
      color: #a1a1aa;
      text-align: left;
      padding: 12px 16px;
      font-size: 11px;
      text-transform: uppercase;
      font-weight: 700;
      letter-spacing: 0.5px;
      border-bottom: 1px solid #27272a;
    }
    td {
      padding: 14px 16px;
      border-bottom: 1px solid #27272a;
      color: #e4e4e7;
      font-size: 14px;
      vertical-align: middle;
    }
    tr:last-child td {
      border-bottom: none;
    }
    .item-name {
      font-weight: 600;
      color: #ffffff;
    }
    .item-variant {
      font-size: 12px;
      color: #a1a1aa;
      margin-top: 3px;
    }
    .summary-row td {
      border-bottom: none;
      padding: 6px 16px;
      color: #a1a1aa;
      font-size: 13px;
    }
    .summary-row.total td {
      color: #ffffff;
      font-weight: 700;
      font-size: 16px;
      border-top: 1px dashed #27272a;
      padding-top: 14px;
      padding-bottom: 14px;
    }
    .details-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-top: 25px;
    }
    .card {
      background-color: #18181b;
      border: 1px solid #27272a;
      border-radius: 10px;
      padding: 18px;
    }
    .card-title {
      font-size: 11px;
      color: #8b5cf6;
      text-transform: uppercase;
      font-weight: 700;
      margin-bottom: 10px;
      letter-spacing: 0.8px;
    }
    .card-text {
      color: #e4e4e7;
      font-size: 13px;
      line-height: 1.5;
    }
    .btn-container {
      text-align: center;
      margin-top: 30px;
    }
    .btn {
      display: inline-block;
      background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
      color: #ffffff !important;
      text-decoration: none;
      padding: 12px 28px;
      font-weight: 600;
      border-radius: 8px;
      box-shadow: 0 4px 15px rgba(99, 102, 241, 0.4);
      font-size: 14px;
    }
    .status-timeline {
      margin: 25px 0;
      padding: 15px;
      background-color: #18181b;
      border-radius: 10px;
      border: 1px solid #27272a;
    }
    .timeline-title {
      font-size: 13px;
      font-weight: 700;
      color: #ffffff;
      margin-bottom: 10px;
    }
    .timeline-note {
      font-size: 13px;
      color: #a1a1aa;
      font-style: italic;
      border-left: 3px solid #8b5cf6;
      padding-left: 10px;
      margin: 10px 0 0 0;
    }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <div class="logo">Obsidian<span>NextGen</span></div>
      </div>
      <div class="content">
        ${bodyContent}
      </div>
      <div class="footer">
        <p>&copy; ${new Date().getFullYear()} Obsidian NextGen. All rights reserved.</p>
        <p>If you have any questions, please contact our support team at support@obsidiannextgen.com</p>
      </div>
    </div>
  </div>
</body>
</html>
  `;
}

/**
 * Format currency to INR (default) or other currency if specified.
 */
function formatCurrency(amount) {
  return `₹${Number(amount).toFixed(2)}`;
}

/**
 * Sends order confirmation email when checkout finishes.
 * @param {Object} order - Mongoose Order Document
 */
async function sendOrderConfirmationEmail(order) {
  try {
    const toEmail = order.email;
    if (!toEmail) {
      console.warn('Cannot send order confirmation: Order email is missing.');
      return;
    }

    const itemsRows = order.items.map(item => {
      const sub = (item.unitPrice * item.quantity).toFixed(2);
      return `
        <tr>
          <td>
            <div class="item-name">${item.name}</div>
            ${item.variantLabel ? `<div class="item-variant">${item.variantLabel}</div>` : ''}
            ${item.sku ? `<div style="font-size: 11px; color: #71717a; margin-top: 2px;">SKU: ${item.sku}</div>` : ''}
          </td>
          <td style="text-align: center;">${item.quantity}</td>
          <td style="text-align: right;">${formatCurrency(item.unitPrice)}</td>
          <td style="text-align: right; font-weight: 600;">${formatCurrency(sub)}</td>
        </tr>
      `;
    }).join('');

    const bodyContent = `
      <div class="badge">Order Confirmed</div>
      <h1>Thank you for your order!</h1>
      <p>We've received your order and are getting it ready. You can track your order using the order number below.</p>
      
      <div class="card" style="margin-bottom: 25px;">
        <div class="card-title">Order Information</div>
        <div class="card-text">
          <strong>Order Number:</strong> ${order.orderNumber}<br>
          <strong>Date:</strong> ${new Date(order.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' })}<br>
          <strong>Payment Method:</strong> ${order.paymentMethod}<br>
          <strong>Payment Status:</strong> ${order.paymentStatus}
        </div>
      </div>

      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th style="text-align: center; width: 60px;">Qty</th>
              <th style="text-align: right; width: 100px;">Price</th>
              <th style="text-align: right; width: 100px;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
            <tr class="summary-row" style="height: 15px;"></tr>
            <tr class="summary-row">
              <td colspan="2"></td>
              <td style="text-align: right;">Subtotal:</td>
              <td style="text-align: right;">${formatCurrency(order.subtotal)}</td>
            </tr>
            ${order.discount > 0 ? `
            <tr class="summary-row">
              <td colspan="2"></td>
              <td style="text-align: right; color: #34d399;">Discount:</td>
              <td style="text-align: right; color: #34d399;">-${formatCurrency(order.discount)}</td>
            </tr>` : ''}
            <tr class="summary-row">
              <td colspan="2"></td>
              <td style="text-align: right;">Tax (8%):</td>
              <td style="text-align: right;">${formatCurrency(order.tax)}</td>
            </tr>
            <tr class="summary-row">
              <td colspan="2"></td>
              <td style="text-align: right;">Shipping:</td>
              <td style="text-align: right;">${formatCurrency(order.shippingCost)}</td>
            </tr>
            <tr class="summary-row total">
              <td colspan="2"></td>
              <td style="text-align: right;">Total:</td>
              <td style="text-align: right; color: #8b5cf6;">${formatCurrency(order.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style="margin-top: 25px;">
        <table style="width: 100%; border: none;">
          <tr>
            <td style="width: 50%; padding: 0 10px 0 0; border: none; vertical-align: top;">
              <div class="card" style="height: 100%; min-height: 120px;">
                <div class="card-title">Shipping Address</div>
                <div class="card-text">
                  <strong>${order.shippingAddress.fullName}</strong><br>
                  ${order.shippingAddress.addressLine1}<br>
                  ${order.shippingAddress.addressLine2 ? `${order.shippingAddress.addressLine2}<br>` : ''}
                  ${order.shippingAddress.city}, ${order.shippingAddress.state} ${order.shippingAddress.postalCode}<br>
                  ${order.shippingAddress.country}<br>
                  Phone: ${order.shippingAddress.phone}
                </div>
              </div>
            </td>
            <td style="width: 50%; padding: 0 0 0 10px; border: none; vertical-align: top;">
              <div class="card" style="height: 100%; min-height: 120px;">
                <div class="card-title">Billing Address</div>
                <div class="card-text">
                  <strong>${order.billingAddress?.fullName || order.shippingAddress.fullName}</strong><br>
                  ${order.billingAddress?.addressLine1 || order.shippingAddress.addressLine1}<br>
                  ${order.billingAddress?.addressLine2 ? `${order.billingAddress.addressLine2}<br>` : (order.shippingAddress.addressLine2 ? `${order.shippingAddress.addressLine2}<br>` : '')}
                  ${order.billingAddress?.city || order.shippingAddress.city}, ${order.billingAddress?.state || order.shippingAddress.state} ${order.billingAddress?.postalCode || order.shippingAddress.postalCode}<br>
                  ${order.billingAddress?.country || order.shippingAddress.country}
                </div>
              </div>
            </td>
          </tr>
        </table>
      </div>
    `;

    const html = getHtmlTemplate(`Order Confirmed - ${order.orderNumber}`, bodyContent);

    const mailOptions = {
      from: `"Obsidian NextGen" <${process.env.SMTP_EMAIL}>`,
      to: toEmail,
      subject: `Order Confirmed! ${order.orderNumber}`,
      html,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log(`Confirmation email sent for Order ${order.orderNumber}: ${info.messageId}`);
    return true;
  } catch (err) {
    console.error('Error sending confirmation email:', err);
    return false;
  }
}

/**
 * Sends order status update email.
 * @param {Object} order - Mongoose Order Document
 * @param {String} note - Description of the update (e.g. status change, tracking info)
 */
async function sendOrderStatusUpdateEmail(order, note = '') {
  try {
    const toEmail = order.email;
    if (!toEmail) {
      console.warn('Cannot send status update email: Order email is missing.');
      return;
    }

    // Determine badge class and color based on order status
    let statusClass = 'status-pending';
    if (order.status === 'Processing') statusClass = 'status-processing';
    if (order.status === 'Shipped') statusClass = 'status-shipped';
    if (order.status === 'Delivered') statusClass = 'status-delivered';
    if (order.status === 'Cancelled') statusClass = 'status-cancelled';

    let trackingContent = '';
    if (order.trackingNumber && order.carrier) {
      trackingContent = `
        <div class="card" style="margin-top: 20px;">
          <div class="card-title">Tracking Information</div>
          <div class="card-text">
            <strong>Carrier:</strong> ${order.carrier}<br>
            <strong>Tracking Number:</strong> ${order.trackingNumber}<br>
            ${order.estimatedDelivery ? `<strong>Estimated Delivery:</strong> ${new Date(order.estimatedDelivery).toLocaleDateString(undefined, { dateStyle: 'long' })}<br>` : ''}
          </div>
        </div>
      `;
    }

    const bodyContent = `
      <div style="margin-bottom: 20px;">
        <span class="badge-status ${statusClass}">${order.status}</span>
      </div>
      <h1>Your Order status has been updated</h1>
      <p>We wanted to let you know that order <strong>${order.orderNumber}</strong> has been updated to <strong>${order.status}</strong>.</p>
      
      <div class="status-timeline">
        <div class="timeline-title">Update Details:</div>
        <div class="timeline-note">${note || `Your order status is now ${order.status}.`}</div>
      </div>

      ${trackingContent}

      <div class="card" style="margin-top: 20px; margin-bottom: 25px;">
        <div class="card-title">Order Summary</div>
        <div class="card-text">
          <strong>Order Number:</strong> ${order.orderNumber}<br>
          <strong>Total Items:</strong> ${order.items.reduce((sum, item) => sum + item.quantity, 0)}<br>
          <strong>Order Total:</strong> ${formatCurrency(order.total)}<br>
          <strong>Payment Method:</strong> ${order.paymentMethod} (${order.paymentStatus})
        </div>
      </div>
    `;

    const html = getHtmlTemplate(`Order Update - ${order.orderNumber}`, bodyContent);

    const mailOptions = {
      from: `"Obsidian NextGen" <${process.env.SMTP_EMAIL}>`,
      to: toEmail,
      subject: `Order Update: ${order.status} - ${order.orderNumber}`,
      html,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log(`Status update email sent for Order ${order.orderNumber}: ${info.messageId}`);
    return true;
  } catch (err) {
    console.error('Error sending status update email:', err);
    return false;
  }
}

module.exports = {
  sendOrderConfirmationEmail,
  sendOrderStatusUpdateEmail,
};
