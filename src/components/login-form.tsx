"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AndroidInstall } from "@/components/android-install";
import { SHOW_INTRO_AFTER_LOGIN_EVENT, SHOW_INTRO_AFTER_LOGIN_KEY } from "@/lib/launch-intro";
import { PasswordField } from "@/components/password-field";

export function LoginForm({ showDemo }: { showDemo: boolean }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(payload: Record<string, string>, endpoint: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to sign in.");
      try {
        window.sessionStorage.setItem(SHOW_INTRO_AFTER_LOGIN_KEY, "true");
      } catch {
        // Continue to the app if browser storage is unavailable.
      }
      window.dispatchEvent(new Event(SHOW_INTRO_AFTER_LOGIN_EVENT));
      router.replace(data.redirectTo);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to sign in."); setBusy(false); }
  }

  return <form className="login-box card" onSubmit={event => { event.preventDefault(); void signIn({ identifier, password }, "/api/auth/login"); }}>
    <div className="eyebrow">Welcome back</div>
    <h1 style={{ fontSize: 27, letterSpacing: -1, marginBottom: 6 }}>Sign in to HUHI</h1>
    <p className="subtle" style={{ marginTop: 0, fontSize: 14 }}>Use your work email or mobile number.</p>
    <div className="field"><label htmlFor="identifier">Email or phone</label><input id="identifier" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="name@huhi.co.ke" required /></div>
    <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
    <Link className="table-link forgot-link" href="/forgot-password">Forgot password?</Link>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="primary full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    <AndroidInstall />
    {showDemo && <><div className="demo-label">Local preview</div>
    <div className="demo-row">
      <button type="button" className="secondary" disabled={busy} onClick={() => void signIn({ role: "BOSS" }, "/api/auth/demo")}>Demo Boss</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => void signIn({ role: "WORKER" }, "/api/auth/demo")}>Demo Worker</button>
    </div></>}
  </form>;
}
