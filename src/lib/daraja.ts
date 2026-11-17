import { normalizeKenyanPhone } from "@/lib/phone";

const SANDBOX_URL = "https://sandbox.safaricom.co.ke";
const PRODUCTION_URL = "https://api.safaricom.co.ke";

type DarajaConfig = { baseUrl: string; consumerKey: string; consumerSecret: string; shortcode: string; passkey: string };
export type StkRequestResult = { merchantRequestId: string; checkoutRequestId: string; customerMessage?: string; responseDescription?: string };

function config(): DarajaConfig {
  const environment = process.env.DARAJA_ENV === "production" ? "production" : "sandbox";
  const values = {
    consumerKey: process.env.DARAJA_CONSUMER_KEY,
    consumerSecret: process.env.DARAJA_CONSUMER_SECRET,
    shortcode: process.env.DARAJA_SHORTCODE,
    passkey: process.env.DARAJA_PASSKEY,
  };
  if (!values.consumerKey || !values.consumerSecret || !values.shortcode || !values.passkey) {
    throw new Error("Daraja credentials are incomplete. Use the local sandbox simulator or configure sandbox credentials.");
  }
  return { baseUrl: environment === "production" ? PRODUCTION_URL : SANDBOX_URL, ...values } as DarajaConfig;
}

export function hasDarajaCredentials() {
  return Boolean(process.env.DARAJA_CONSUMER_KEY && process.env.DARAJA_CONSUMER_SECRET && process.env.DARAJA_SHORTCODE && process.env.DARAJA_PASSKEY);
}

function darajaTimestamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value ?? "00";
  return `${part("year")}${part("month")}${part("day")}${part("hour")}${part("minute")}${part("second")}`;
}

async function accessToken(settings: DarajaConfig) {
  const basic = Buffer.from(`${settings.consumerKey}:${settings.consumerSecret}`).toString("base64");
  const response = await fetch(`${settings.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` }, cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string") throw new Error("Daraja authentication failed. Check the sandbox app credentials.");
  return data.access_token as string;
}

async function postDaraja<T>(path: string, body: object): Promise<T> {
  const settings = config();
  const token = await accessToken(settings);
  const response = await fetch(`${settings.baseUrl}${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.errorMessage === "string" ? data.errorMessage : typeof data.errorCode === "string" ? data.errorCode : "Daraja rejected the request.";
    throw new Error(message);
  }
  return data as T;
}

export async function initiateStkPush(input: { phone: string; amount: number; accountReference: string; description: string }): Promise<StkRequestResult> {
  const settings = config();
  const timestamp = darajaTimestamp();
  const password = Buffer.from(`${settings.shortcode}${settings.passkey}${timestamp}`).toString("base64");
  const phone = normalizeKenyanPhone(input.phone);
  const callbackUrl = process.env.DARAJA_CALLBACK_URL;
  if (!callbackUrl || !callbackUrl.startsWith("https://")) throw new Error("Set DARAJA_CALLBACK_URL to a public HTTPS callback before using Daraja sandbox requests.");
  const result = await postDaraja<Record<string, unknown>>("/mpesa/stkpush/v1/processrequest", {
    BusinessShortCode: settings.shortcode,
    Password: password,
    Timestamp: timestamp,
    TransactionType: "CustomerPayBillOnline",
    Amount: Math.max(1, Math.round(input.amount)),
    PartyA: phone,
    PartyB: settings.shortcode,
    PhoneNumber: phone,
    CallBackURL: callbackUrl,
    AccountReference: input.accountReference.slice(0, 12),
    TransactionDesc: input.description.slice(0, 13),
  });
  if (result.ResponseCode !== "0" || typeof result.MerchantRequestID !== "string" || typeof result.CheckoutRequestID !== "string") {
    const message = typeof result.ResponseDescription === "string" ? result.ResponseDescription : "Daraja did not accept this STK request.";
    throw new Error(message);
  }
  return {
    merchantRequestId: result.MerchantRequestID,
    checkoutRequestId: result.CheckoutRequestID,
    customerMessage: typeof result.CustomerMessage === "string" ? result.CustomerMessage : undefined,
    responseDescription: typeof result.ResponseDescription === "string" ? result.ResponseDescription : undefined,
  };
}

export async function queryStkPush(checkoutRequestId: string) {
  const settings = config();
  const timestamp = darajaTimestamp();
  const password = Buffer.from(`${settings.shortcode}${settings.passkey}${timestamp}`).toString("base64");
  return postDaraja<Record<string, unknown>>("/mpesa/stkpushquery/v1/query", {
    BusinessShortCode: settings.shortcode,
    Password: password,
    Timestamp: timestamp,
    CheckoutRequestID: checkoutRequestId,
  });
}
