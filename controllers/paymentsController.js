// backend/controllers/paymentsController.js
const { PrismaClient } = require("@prisma/client");
const stripe = require("../lib/stripe");

const prisma = new PrismaClient();

async function getPatientIdForUser(userId) {
  const pat = await prisma.patient.findUnique({ where: { userId } });
  return pat?.id || null;
}

// GET /api/payments/invoices/mine
exports.listMyInvoices = async (req, res) => {
  try {
    const patientId = await getPatientIdForUser(req.user.userId);
    if (!patientId) {
      return res
        .status(404)
        .json({ success: false, message: "Patient not found" });
    }

    const invoices = await prisma.invoice.findMany({
      where: { patientId },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, data: invoices });
  } catch (e) {
    console.error("listMyInvoices", e);
    res
      .status(500)
      .json({ success: false, message: "Failed to load invoices" });
  }
};

// GET /api/payments/invoices/:id
exports.getInvoice = async (req, res) => {
  try {
    const patientId = await getPatientIdForUser(req.user.userId);
    if (!patientId) {
      return res
        .status(404)
        .json({ success: false, message: "Patient not found" });
    }

    const invoice = await prisma.invoice.findFirst({
      where: { id: req.params.id, patientId },
    });

    if (!invoice) {
      return res
        .status(404)
        .json({ success: false, message: "Invoice not found" });
    }

    res.json({ success: true, data: invoice });
  } catch (e) {
    console.error("getInvoice", e);
    res
      .status(500)
      .json({ success: false, message: "Failed to load invoice" });
  }
};

// POST /api/payments/checkout-session   body: { invoiceId }
exports.createCheckoutSession = async (req, res) => {
  try {
    const userId = req.user.userId;
    const patientId = await getPatientIdForUser(userId);
    if (!patientId) {
      return res
        .status(404)
        .json({ success: false, message: "Patient not found" });
    }

    const { invoiceId } = req.body || {};
    if (!invoiceId) {
      return res
        .status(400)
        .json({ success: false, message: "invoiceId is required" });
    }

    const inv = await prisma.invoice.findFirst({
      where: { id: invoiceId, patientId },
    });
    if (!inv) {
      return res
        .status(404)
        .json({ success: false, message: "Invoice not found" });
    }
    if (inv.status !== "DUE") {
      return res
        .status(400)
        .json({ success: false, message: "Invoice is not due" });
    }

    const appUrl = process.env.APP_URL || "http://localhost:5173";

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      success_url: `${appUrl}/patient/billings?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/patient/billings?canceled=1`,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: inv.amountCents,
            product_data: {
              name: inv.description || "Medical invoice",
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        invoiceId: inv.id,
        patientId,
      },
    });

    await prisma.payment.create({
      data: {
        invoiceId: inv.id,
        provider: "STRIPE",
        stripeSessionId: session.id,
        amountCents: inv.amountCents,
        status: "REQUIRES_PAYMENT",
      },
    });

    res
      .status(201)
      .json({ success: true, url: session.url, sessionId: session.id });
  } catch (e) {
    console.error("createCheckoutSession", e);
    res.status(500).json({
      success: false,
      message: "Failed to create checkout session",
    });
  }
};

// POST /api/payments/confirm   body: { sessionId }
exports.confirmCheckout = async (req, res) => {
  const { sessionId } = req.body || {};
  if (!sessionId) {
    return res
      .status(400)
      .json({ success: false, message: "sessionId is required" });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (!session) {
      return res
        .status(404)
        .json({ success: false, message: "Session not found" });
    }

    if (session.payment_status !== "paid") {
      return res.json({
        success: true,
        updated: false,
        paymentStatus: session.payment_status,
      });
    }

    const pay = await prisma.payment.findFirst({
      where: { stripeSessionId: session.id },
    });

    if (!pay) {
      return res
        .status(404)
        .json({ success: false, message: "Payment row not found" });
    }

    let receiptUrl = null;
    if (session.payment_intent) {
      const pi = await stripe.paymentIntents.retrieve(
        session.payment_intent,
        { expand: ["latest_charge"] }
      );
      receiptUrl = pi?.latest_charge?.receipt_url || null;
    }

    await prisma.$transaction([
      prisma.payment.update({
        where: { id: pay.id },
        data: {
          status: "SUCCEEDED",
          stripePaymentIntentId: session.payment_intent || null,
        },
      }),
      prisma.invoice.update({
        where: { id: pay.invoiceId },
        data: { status: "PAID", receiptUrl },
      }),
    ]);

    res.json({
      success: true,
      updated: true,
      paymentStatus: "paid",
      receiptUrl,
    });
  } catch (e) {
    console.error("confirmCheckout", e);
    res.status(500).json({
      success: false,
      message: "Failed to confirm payment",
    });
  }
};

// Webhook: /api/payments/webhook
exports.webhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const sessionId = session.id;

      const pay = await prisma.payment.findFirst({
        where: { stripeSessionId: sessionId },
      });

      if (!pay) {
        console.warn("No payment row for session", sessionId);
      } else {
        let receiptUrl = null;
        if (session.payment_intent) {
          const pi = await stripe.paymentIntents.retrieve(
            session.payment_intent,
            { expand: ["latest_charge"] }
          );
          receiptUrl = pi?.latest_charge?.receipt_url || null;
        }

        await prisma.$transaction([
          prisma.payment.update({
            where: { id: pay.id },
            data: {
              status: "SUCCEEDED",
              stripePaymentIntentId: session.payment_intent || null,
            },
          }),
          prisma.invoice.update({
            where: { id: pay.invoiceId },
            data: { status: "PAID", receiptUrl },
          }),
        ]);
      }
    }

    res.json({ received: true });
  } catch (e) {
    console.error("webhook handler error", e);
    res.status(500).json({ ok: false });
  }
};
