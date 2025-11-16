// backend/routes/paymentsRoutes.js
const express = require("express");
const router = express.Router();
const { authenticateToken } = require("../middleware/auth");
const controller = require("../controllers/paymentsController");

// All payment routes require auth
router.use(authenticateToken);

// List current patient's invoices
// GET /api/payments/invoices/mine
router.get("/invoices/mine", controller.listMyInvoices);

// Get single invoice by id (must belong to patient)
// GET /api/payments/invoices/:id
router.get("/invoices/:id", controller.getInvoice);

// Create a checkout session for an invoice
// POST /api/payments/checkout-session
router.post("/checkout-session", controller.createCheckoutSession);

// Confirm a Stripe checkout session after redirect back
// POST /api/payments/confirm
router.post("/confirm", controller.confirmCheckout);

module.exports = router;
