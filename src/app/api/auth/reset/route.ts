import { z } from "zod";
import { clearSession } from "@/lib/auth";
import { allowRecovery, newPassword, recoveryRequestIsJson, recoverySource, recoveryToken, resetPassword } from "@/lib/password-recovery";

const form = z.object({ token: recoveryToken, password: newPassword });

export async function POST(request: Request) {
  if (!recoveryRequestIsJson(request)) return Response.json({ error: "Use the password reset form." }, { status: 415 });
  const input = form.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Use the reset link and a password of at least 12 characters and at most 72 bytes." }, { status: 400 });
  if (!await allowRecovery("redeem", recoverySource(request), 30)) {
    return Response.json({ error: "Too many reset attempts. Try again later." }, { status: 429 });
  }
  if (!await resetPassword(input.data.token, input.data.password)) {
    return Response.json({ error: "This reset link is invalid, expired, or already used. Request a new link." }, { status: 400 });
  }
  await clearSession();
  return Response.json({ success: true });
}
