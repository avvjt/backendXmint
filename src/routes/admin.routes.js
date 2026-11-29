import express from "express";

import {
  getAdminWithdrawals,
} from "../controllers/admin.controller.js";

import protect from "../middlewares/auth.middleware.js";
import {
  getUpiSettings,
  updateUpiSettings,
} from "../controllers/paymentSettings.controller.js";
import requireAdmin from "../middlewares/admin.middleware.js";

const router = express.Router();


// Withdrawals - view only
router.get(
  "/admin/withdrawals",
  protect,
  requireAdmin,
  getAdminWithdrawals
);

// UPI Payment Settings - admin only
router.get(
  "/admin/payment-settings/upi",
  protect,
  requireAdmin,
  getUpiSettings
);

router.put(
  "/admin/payment-settings/upi",
  protect,
  requireAdmin,
  updateUpiSettings
);

export default router;
