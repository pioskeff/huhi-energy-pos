export function POST() {
  return Response.json({ error: "STK Push has been retired. Record direct Paybill payments from checkout." }, { status: 410 });
}
