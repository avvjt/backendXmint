
import crypto from "crypto";

const getSecret = () => {
  const secret = process.env.UPI_QUOTE_SECRET;

  if (!secret) {
    throw new Error("UPI_QUOTE_SECRET is not configured.");
  }

  return secret;
};

export const createUpiQuoteToken = (rate, fetchedAt) => {
  const payload = {
    rate: Number(rate),
    fetchedAt: new Date(fetchedAt).getTime(),
    expiresAt: Date.now() + 5 * 60 * 1000,
  };

  const encodedPayload = Buffer
    .from(JSON.stringify(payload))
    .toString("base64url");

  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
};

export const verifyUpiQuoteToken = (token) => {
  if (typeof token !== "string") {
    throw new Error("Exchange-rate quote is missing.");
  }

  const parts = token.split(".");

  if (parts.length !== 2) {
    throw new Error("Invalid exchange-rate quote.");
  }

  const [encodedPayload, receivedSignature] = parts;

  const expectedSignature = crypto
    .createHmac("sha256", getSecret())
    .update(encodedPayload)
    .digest();

  let actualSignature;

  try {
    actualSignature = Buffer.from(
      receivedSignature,
      "base64url"
    );
  } catch {
    throw new Error("Invalid exchange-rate quote.");
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !crypto.timingSafeEqual(actualSignature, expectedSignature)
  ) {
    throw new Error("Invalid exchange-rate quote signature.");
  }

  let payload;

  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    );
  } catch {
    throw new Error("Invalid exchange-rate quote.");
  }

  const now = Date.now();

if (
  !Number.isFinite(payload.rate) ||
  payload.rate <= 0 ||
  !Number.isFinite(payload.fetchedAt) ||
  payload.fetchedAt <= 0 ||
  payload.fetchedAt > now + 30_000 ||
  !Number.isFinite(payload.expiresAt) ||
  payload.expiresAt <= now ||
  payload.expiresAt <= payload.fetchedAt
) {
  throw new Error(
    "Invalid or expired exchange-rate quote. Please refresh."
  );
}

  return payload;
};
