"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Person = { id: string; name: string; email: string; phone: string; role: string; isActive: boolean };

export function StaffForm({ person, emailEnabled }: { person?: Person; emailEnabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function send(payload: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/staff", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save staff changes.");
      setMessage(result.message);
      if (!person) form?.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save staff changes.");
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const { name, email, phone, role, password } = Object.fromEntries(values);
    void send(person ? { action: "edit", id: person.id, name, email, phone } :
      { action: "create", name, email, phone, role, password: password || undefined }, form);
  }
  return <form className="card cash-form" onSubmit={submit}>
    <h3>{person ? person.name : "Add employee"}</h3>
    {person && <p className="subtle">{person.role === "MANAGER" ? "Manager" : "Worker"} · {person.isActive ? "Active" : "Inactive"}</p>}
    <fieldset disabled={busy} className="payment-entry">
      <label className="form-label">Name<input name="name" defaultValue={person?.name} required maxLength={100} /></label>
      <label className="form-label">Email<input name="email" type="email" defaultValue={person?.email} required maxLength={254} /></label>
      <label className="form-label">Mobile number<input name="phone" type="tel" defaultValue={person?.phone} required maxLength={30} /></label>
      {!person && <>
        <label className="form-label">Role<select name="role"><option value="WORKER">Worker</option><option value="MANAGER">Manager</option></select></label>
        <label className="form-label">Initial password {emailEnabled && "(optional)"}<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={72} required={!emailEnabled} /></label>
        <p className="subtle">{emailEnabled ? "Leave the password blank to use an email setup link after saving." : "Email setup is unavailable. Set an initial password and share it privately."}</p>
      </>}
      <button className="primary" type="submit">{person ? "Save details" : "Add employee"}</button>
      {person && <>
        {person.isActive && emailEnabled && <button className="secondary" type="button" onClick={() => void send({ action: "invite", id: person.id })}>Email setup link</button>}
        <button className="secondary" type="button" onClick={() => {
          if (!person.isActive || window.confirm("Deactivate this account and sign the employee out?")) {
            void send({ action: "active", id: person.id, active: !person.isActive });
          }
        }}>{person.isActive ? "Deactivate" : "Reactivate"}</button>
      </>}
    </fieldset>
    {message && <p role="status">{message}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </form>;
}
