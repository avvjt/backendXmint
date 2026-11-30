
import mongoose from "mongoose";
import Deposit from "../models/deposit.model.js";
import Wallet from "../models/wallet.model.js";
import PaymentSettings from "../models/paymentSettings.model.js";
import { getUsdtInrRate } from "../services/exchangeRate.service.js";
import { uploadBufferToCloudinary } from "../services/cloudinaryUpload.service.js";
import cloudinary from "../config/cloudinary.js";
import { createUpiQuoteToken } from "../services/upiQuote.service.js";
import { verifyUpiQuoteToken } from "../services/upiQuote.service.js";

const DEPOSIT_ADDRESS =
  process.env.BSC_DEPOSIT_ADDRESS ||
  "0x6331421329FB4D7b17742c22feF0f388EAe4a3ED";

export const submitManualDeposit = async (req, res) => {
  try {
    const userId = req.user?.id;
    const amount = Number(req.body?.amount);
    const txHash = String(req.body?.txHash || "").trim().toLowerCase();

    if (!userId || !mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!Number.isFinite(amount) || amount < 50 || amount > 1_000_000_000) {
      return res.status(400).json({
        success: false,
        message: "Minimum deposit is 50 USDT.",
      });
    }

    // Accept USDT amounts with up to 6 decimal places.
    if (Math.abs(amount * 1_000_000 - Math.round(amount * 1_000_000)) > 0.0001) {
      return res.status(400).json({
        success: false,
        message: "Amount supports up to 6 decimal places.",
      });
    }

    if (!/^0x[a-f0-9]{64}$/.test(txHash)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid transaction hash.",
      });
    }

    // A transaction hash can only be submitted once across all users.
    const existingDeposit = await Deposit.findOne({ txHash }).lean();

    if (existingDeposit) {
      return res.status(409).json({
        success: false,
        message: "This transaction hash has already been submitted.",
      });
    }

    const wallet = await Wallet.findOne({ user: userId });

    if (!wallet) {
      return res.status(404).json({
        success: false,
        message: "User wallet not found.",
      });
    }

    // Never trust the asset, network, or recipient sent by the client.
    const deposit = await Deposit.create({
      user: userId,
      wallet: wallet._id,
      asset: "USDT",
      network: "BEP20",
      depositAddress: DEPOSIT_ADDRESS,
      amount,
      txHash,
      status: "PENDING",
      confirmations: 0,
      submittedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "Deposit submitted for review.",
      deposit: {
        id: deposit._id,
        amount: deposit.amount,
        txHash: deposit.txHash,
        asset: deposit.asset,
        network: deposit.network,
        status: deposit.status,
        submittedAt: deposit.submittedAt,
      },
    });
  } catch (error) {
    // Also handles duplicate submissions racing against the unique index.
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This transaction hash has already been submitted.",
      });
    }

    console.error("Manual deposit submission failed:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit deposit. Please try again.",
    });
  }
};


// ==========================================
// GET LOGGED-IN USER'S DEPOSIT HISTORY
// ==========================================

export const getMyDeposits = async (req, res) => {
  try {
    const userId = req.user?.id;

    if (!userId || !mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const deposits = await Deposit.find({
      user: userId,
    })
      .select(
        "paymentMethod asset network amount inrAmount exchangeRate utr txHash status rejectionReason submittedAt createdAt confirmedAt"
      )
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({
      success: true,
      deposits,
    });
  } catch (error) {
    console.error("User deposit history error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch deposit history.",
    });
  }
};


export const getUpiDepositInfo = async (req, res) => {
  try {
    const settings = await PaymentSettings.findOne({
      key: "upi",
      isActive: true,
    }).lean();

    if (!settings) {
      return res.status(503).json({
        success: false,
        message: "UPI deposits are currently unavailable.",
      });
    }

    const quote = await getUsdtInrRate();

    const quoteToken = createUpiQuoteToken(
  quote.rate,
  quote.fetchedAt
);

    return res.json({
  success: true,
  settings: {
    upiId: settings.upiId,
    payeeName: settings.payeeName,
  },
  exchangeRate: quote.rate,
  currency: quote.currency,
  rateSource: quote.source,
  fetchedAt: quote.fetchedAt,
  quoteToken,
});
  } catch (error) {
    console.error("UPI deposit info error:", error);

    return res.status(503).json({
      success: false,
      message: "Unable to load UPI payment information.",
    });
  }
};

// ==========================================
// SUBMIT UPI DEPOSIT
// ==========================================

export const submitUpiDeposit = async (req, res) => {
  let uploadedScreenshot = null;

  try {
    const userId = req.user?.id;
    const inrAmount = Number(req.body?.inrAmount);
    const utr = String(req.body?.utr || "")
      .trim()
      .toUpperCase();

    // Authentication
    if (!userId || !mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    // INR amount validation
    if (
      !Number.isFinite(inrAmount) ||
      inrAmount < 1000 ||
      inrAmount > 1_000_000_000
    ) {
      return res.status(400).json({
        success: false,
        message: "Minimum UPI deposit is ₹1,000.",
      });
    }

    if (
      Math.abs(inrAmount * 100 - Math.round(inrAmount * 100)) >
      0.0001
    ) {
      return res.status(400).json({
        success: false,
        message: "INR amount supports up to 2 decimal places.",
      });
    }

    // UTR validation
    if (!/^[A-Z0-9]{6,22}$/.test(utr)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid UPI transaction reference (UTR).",
      });
    }

    // Screenshot validation
    if (!req.file?.buffer) {
      return res.status(400).json({
        success: false,
        message: "Payment screenshot is required.",
      });
    }

    // Check duplicate UTR
    const existingDeposit = await Deposit.findOne({ utr }).lean();

    if (existingDeposit) {
      return res.status(409).json({
        success: false,
        message: "This UTR has already been submitted.",
      });
    }

    // Get active UPI payment settings
    const paymentSettings = await PaymentSettings.findOne({
      key: "upi",
      isActive: true,
    }).lean();

    if (!paymentSettings) {
      return res.status(503).json({
        success: false,
        message: "UPI deposits are currently unavailable.",
      });
    }

    // Find user's wallet
    const wallet = await Wallet.findOne({ user: userId });

    if (!wallet) {
      return res.status(404).json({
        success: false,
        message: "User wallet not found.",
      });
    }


// Verify the signed exchange-rate quote from backend
const { quoteToken } = req.body;

if (!quoteToken) {
  return res.status(400).json({
    success: false,
    message: "Exchange-rate quote is missing. Please refresh.",
  });
}

let verifiedQuote;

try {
  verifiedQuote = verifyUpiQuoteToken(quoteToken);
} catch (error) {
  return res.status(400).json({
    success: false,
    message: error.message,
  });
}

const exchangeRate = verifiedQuote.rate;

// Backend calculates USDT amount.
// Never trust a USDT amount sent by the frontend.
const usdtAmount =
  Math.round((inrAmount / exchangeRate) * 1_000_000) /
  1_000_000;

if (!Number.isFinite(usdtAmount) || usdtAmount <= 0) {
  throw new Error("Unable to calculate USDT deposit amount.");
}

    // Upload screenshot to Cloudinary
    uploadedScreenshot = await uploadBufferToCloudinary(
      req.file.buffer
    );

    // Create pending deposit
    const deposit = await Deposit.create({
      user: userId,
      wallet: wallet._id,

      paymentMethod: "UPI",
      asset: "USDT",
      network: "UPI",

      amount: usdtAmount,
      inrAmount,

      exchangeRate,
rateSource: "CoinGecko",
rateFetchedAt: new Date(verifiedQuote.fetchedAt),

      utr,

      paymentScreenshot: {
        url: uploadedScreenshot.url,
        publicId: uploadedScreenshot.publicId,
      },

      // Save the payment details used for this deposit.
      // Later admin setting changes won't affect this record.
      paymentDetails: {
        upiId: paymentSettings.upiId,
        payeeName: paymentSettings.payeeName,
      },

      status: "PENDING",
      confirmations: 0,
      submittedAt: new Date(),
    });

    return res.status(201).json({
      success: true,
      message: "UPI deposit submitted for admin verification.",
      deposit: {
        id: deposit._id,
        inrAmount: deposit.inrAmount,
        amount: deposit.amount,
        exchangeRate: deposit.exchangeRate,
        utr: deposit.utr,
        status: deposit.status,
        submittedAt: deposit.submittedAt,
      },
    });
  } catch (error) {
    // Delete the uploaded screenshot if database creation fails.
    if (uploadedScreenshot?.publicId) {
      try {
        await cloudinary.uploader.destroy(
          uploadedScreenshot.publicId,
          { resource_type: "image" }
        );
      } catch (cleanupError) {
        console.error(
          "Cloudinary cleanup failed:",
          cleanupError
        );
      }
    }

    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This UTR has already been submitted.",
      });
    }

    console.error("UPI deposit submission failed:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit UPI deposit. Please try again.",
    });
  }
};
      
