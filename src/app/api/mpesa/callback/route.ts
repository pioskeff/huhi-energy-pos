import { NextResponse } from "next/server";
import { applyStkResult } from "@/lib/mpesa-settlement";

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null);
  const callback = payload?.Body?.stkCallback;
  if (!callback || typeof callback.CheckoutRequestID !== "string" || typeof callback.ResultCode !== "number") {
    return NextResponse.json({ ResultCode: 1, ResultDesc: "Invalid callback payload" }, { status: 400 });
  }
  const metadata = Array.isArray(callback.CallbackMetadata?.Item) ? callback.CallbackMetadata.Item : [];
  const receipt = metadata.find((item: { Name?: string }) => item?.Name === "MpesaReceiptNumber")?.Value;
  try {
    await applyStkResult({
      checkoutRequestId: callback.CheckoutRequestID,
      resultCode: callback.ResultCode,
      resultDesc: typeof callback.ResultDesc === "string" ? callback.ResultDesc : "Daraja payment result",
      ...(typeof receipt === "string" ? { receiptNo: receipt } : {}),
      raw: payload,
    });
    return NextResponse.json({ ResultCode: 0, ResultDesc: "Accepted" });
  } catch {
    return NextResponse.json({ ResultCode: 1, ResultDesc: "Callback processing failed" }, { status: 500 });
  }
}
