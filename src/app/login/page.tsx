import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/auth";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect(session.role === "BOSS" ? "/dashboard" : "/pos/home");
  return <main className="login-wrap">
    <section className="login-aside" aria-label="About HUHI Energy POS"><Brand /><div className="login-visual"><h2>HUHI Energy<br /><span>Smart POS</span></h2><p className="subtle">Record LPG sales and Paybill payments, track cylinders, and reconcile daily cash.</p></div></section>
    <section className="login-panel"><LoginForm showDemo={process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_LOGIN === "true"} /></section>
  </main>;
}
