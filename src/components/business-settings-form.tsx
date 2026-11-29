"use client";

import { useState, type FormEvent } from "react";
import type { BusinessSettingsFormValues } from "@/lib/business-settings";
import { MAX_DISCOUNT_MINIMUM_CYLINDERS } from "@/lib/business-settings";

const fields = [
  { name: "businessName", label: "Business name", maxLength: 120 },
  { name: "receiptContact", label: "Receipt contact", maxLength: 120 },
  { name: "receiptAddress", label: "Receipt address", maxLength: 200 },
  { name: "paybillNumber", label: "Customer Paybill number", maxLength: 20 },
  { name: "paybillAccount", label: "Customer Paybill account reference or instructions", maxLength: 120 },
  { name: "cashDepositDestination", label: "Worker cash deposit destination", maxLength: 120 },
] as const;

export function BusinessSettingsForm({ initial }: { initial: BusinessSettingsFormValues }) {
  const [settings, setSettings] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.settings) {
        throw new Error(result?.error ?? "Could not save business settings.");
      }
      setSettings(result.settings);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save business settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card business-settings-form" onSubmit={save}>
      {fields.map(({ name, label, maxLength }) => (
        <label className="form-label" key={name}>
          {label}
          <input
            value={settings[name]}
            maxLength={maxLength}
            required={name === "businessName"}
            inputMode={name === "paybillNumber" ? "numeric" : undefined}
            pattern={name === "paybillNumber" ? "[0-9]*" : undefined}
            disabled={busy}
            onChange={event => {
              setSettings({ ...settings, [name]: event.target.value });
              setSaved(false);
            }}
          />
        </label>
      ))}
      <label className="form-label">Minimum cylinders per worker discount request
        <input type="number" inputMode="numeric" min={1} max={MAX_DISCOUNT_MINIMUM_CYLINDERS} step={1}
          value={settings.discountMinimumCylinders ?? ""} disabled={busy} onChange={event => {
            setSettings({ ...settings, discountMinimumCylinders: event.target.value === "" ? null : Number(event.target.value) });
            setSaved(false);
          }} />
        <span className="subtle">Leave blank while the minimum is pending. Requests remain available for any order size until a minimum is saved.</span>
      </label>
      <p className="subtle">Leave optional fields blank until HUHI confirms the details.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p role="status">Settings saved.</p>}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
