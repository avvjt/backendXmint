
import express from "express";
import protect from "../middlewares/auth.middleware.js";
import upiUpload from "../middlewares/upiUpload.middleware.js";

import {
  submitManualDeposit,
  getMyDeposits,
  submitUpiDeposit,
  getUpiDepositInfo,
} from "../controllers/deposit.controller.js";

const router = express.Router();

// Existing BEP20 deposit
router.post(
  "/deposits/manual",
  protect,
  submitManualDeposit
);

// Existing deposit history
router.get(
  "/deposits/history",
  protect,
  getMyDeposits
);

router.get("/deposits/upi-info", protect, getUpiDepositInfo);

// New UPI deposit
router.post(
  "/deposits/upi",
  protect,
  upiUpload.single("screenshot"),
  submitUpiDeposit
);

export default router;
