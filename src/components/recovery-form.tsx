"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { PasswordField } from "@/components/password-field";

export function RecoveryForm({ reset = false }: { reset?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get("password") ?? "");
    if (reset && password !== values.get("confirmation")) {
      setError("The passwords must match.");
      return;
    }
    const token = reset ? window.location.hash.slice(1) : "";
    if (reset && !token) {
      setError("Open the link from your reset email or request a new link.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(reset ? "/api/auth/reset" : "/api/auth/forgot", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reset ? { token, password } : { email: values.get("email") }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? "Unable to complete password recovery.");
      if (reset) {
        window.history.replaceState(null, "", "/reset-password");
        form.reset();
      }
      setMessage(reset ? "Password updated. Sign in with your new password." : result.message);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to complete password recovery.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="login-box card recovery-form" onSubmit={submit}>
    <h1>{reset ? "Set a new password" : "Forgot password?"}</h1>
    <p className="subtle">{reset ? "Choose a password with at least 12 characters." : "Enter the email address you use for HUHI Energy POS."}</p>
    {(!reset || !message) && <fieldset disabled={busy}>
      {reset ? <>
        <PasswordField id="new-password" label="New password" name="password" autoComplete="new-password" minLength={12} required />
        <PasswordField id="confirm-password" label="Confirm password" name="confirmation" autoComplete="new-password" minLength={12} required />
      </> : <div className="field"><label htmlFor="recovery-email">Email address</label>
        <input id="recovery-email" type="email" name="email" autoComplete="email" maxLength={254} required />
      </div>}
      <button className="primary full" type="submit">{busy ? "Submitting…" : reset ? "Save new password" : "Send reset link"}</button>
    </fieldset>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <div className="recovery-links"><Link className="table-link" href="/login">Back to sign in</Link>
      {reset && !message && <Link className="table-link" href="/forgot-password">Request a new link</Link>}
    </div>
  </form>;
}
