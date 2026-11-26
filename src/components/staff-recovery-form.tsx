"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function StaffRecoveryForm({ workerId, enabled, canGrant, emailConfigured }: {
  workerId: string; enabled: boolean; canGrant: boolean; emailConfigured: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(action: "send" | "permission") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/auth/staff-recovery", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workerId, action, enabled: !enabled }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Could not complete the request.");
      setMessage(result.message);
      if (action === "permission") router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not complete the request.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="staff-recovery-actions">
    <button className="secondary" disabled={busy || !emailConfigured} onClick={() => void submit("send")} type="button">Email reset link</button>
    {canGrant && <button className="secondary" disabled={busy} onClick={() => void submit("permission")} type="button">{enabled ? "Revoke recovery access" : "Allow staff recovery"}</button>}
    {message && <p role="status">{message}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
