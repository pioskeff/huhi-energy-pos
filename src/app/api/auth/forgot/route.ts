import { after } from "next/server";
import { allowRecovery, issuePasswordReset, recoveryEmail, recoveryMailSettings, recoveryRequestIsJson, recoverySource } from "@/lib/password-recovery";

export async function POST(request: Request) {
  if (!recoveryRequestIsJson(request)) return Response.json({ error: "Use the password recovery form." }, { status: 415 });
  const parsed = recoveryEmail.safeParse((await request.json().catch(() => null))?.email);
  if (!parsed.success) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  if (!recoveryMailSettings()) return Response.json({ error: "Password recovery email is unavailable. Contact the HUHI administrator." }, { status: 503 });
  const source = recoverySource(request);
  after(async () => {
    try {
      if (!await allowRecovery("self-source", source, 25)) return;
      if (!await allowRecovery("self-address", parsed.data, 3)) return;
      if (await issuePasswordReset({ email: parsed.data }) === "failed") console.error("Password recovery email could not be confirmed.");
    } catch {
      console.error("Password recovery request could not be processed.");
    }
  });
  return Response.json({ message: "If this email belongs to an active account, a reset link will be sent." }, { status: 202 });
}
