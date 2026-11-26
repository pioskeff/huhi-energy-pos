import type { Metadata } from "next";
import { RecoveryForm } from "@/components/recovery-form";

export const metadata: Metadata = { title: "Reset password · HUHI Energy", referrer: "no-referrer", robots: { index: false } };

export default function ResetPasswordPage() {
  return <main className="login-panel"><RecoveryForm reset /></main>;
}
