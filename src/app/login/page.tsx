import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/auth";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect(session.role === "BOSS" ? "/dashboard" : "/pos/home");
  return <main className="login-wrap">
    <section className="login-aside"><Brand /><div className="login-visual"><div className="eyebrow">HUHI Energy operations</div><h1>Every cylinder.<br /><span>Accounted for.</span></h1><p className="subtle" style={{ fontSize: 17, lineHeight: 1.7 }}>A simple counter and field delivery workspace for sales, M-Pesa collections, and live cylinder stock.</p></div><p className="subtle" style={{ fontSize: 12 }}>Secure workspace · Kenya</p></section>
    <section className="login-panel"><LoginForm showDemo={process.env.NODE_ENV !== "production" && process.env.ALLOW_DEMO_LOGIN === "true"} /></section>
  </main>;
}
