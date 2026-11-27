"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeClosed } from "lucide-react";

export function PasswordField({ label, id, ...input }: ComponentProps<"input"> & { label: string; id: string }) {
  const [shown, setShown] = useState(false);
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="password-input">
      <input {...input} id={id} type={shown ? "text" : "password"} />
      <button type="button" className="secondary" aria-controls={id} aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        onClick={() => setShown(value => !value)}>
        {shown ? <Eye size={20} aria-hidden="true" /> : <EyeClosed size={20} aria-hidden="true" />}
      </button>
    </div>
  </div>;
}
