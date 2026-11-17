"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Plus } from "lucide-react";
import { BrandForm } from "@/components/brand-form";

type Period = "daily" | "weekly" | "monthly" | "yearly";
type Analytics = { revenue: number; salesCount: number; cylindersSold: number; refillVolume: number; outrightVolume: number; mpesaAttemptCount: number; mpesaSuccessCount: number; mpesaSuccessRate: number; brands: { name: string; revenue: number; volume: number; share: number }[]; brandWeights: { brand: string; kg6: number; kg13: number }[]; trend: { key: string; label: string; revenue: number; cylinders: number }[] };
const periods: { key: Period; label: string }[] = [{ key: "daily", label: "Daily" }, { key: "weekly", label: "Weekly" }, { key: "monthly", label: "Monthly" }, { key: "yearly", label: "Yearly" }];
const money = (amount: number) => `KES ${amount.toLocaleString("en-KE")}`;

export function AnalyticsPanel({ initial }: { initial: Analytics }) {
  const [period, setPeriod] = useState<Period>("daily");
  const [data, setData] = useState<Analytics>(initial);
  const [loading, setLoading] = useState(false);
  const [brandOpen, setBrandOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/analytics?period=${period}`, { cache: "no-store" }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load analytics.");
      if (active) setData(result);
    }).catch(caught => { if (active) setError(caught instanceof Error ? caught.message : "Could not load analytics."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period]);

  return <>
    <div className="dashboard-toolbar"><div className="period-switch">{periods.map(item => <button className={period === item.key ? "active" : ""} key={item.key} onClick={() => { setLoading(true); setError(""); setPeriod(item.key); }}>{item.label}</button>)}</div><button className="primary add-brand-button" onClick={() => setBrandOpen(true)}><Plus size={17} /> Add gas brand</button></div>
    {error && <div className="inline-alert error-alert">{error}</div>}
    <div className={`analytics-body ${loading ? "is-loading" : ""}`}>
      <div className="stat-grid analytics-kpis"><article className="card stat"><div className="stat-label">Total revenue</div><div className="stat-value">{money(data.revenue)}</div><div className="stat-foot">{period} completed sales</div></article><article className="card stat"><div className="stat-label">Cylinders sold</div><div className="stat-value">{data.cylindersSold}</div><div className="stat-foot">{data.refillVolume} refill · {data.outrightVolume} outright</div></article><article className="card stat"><div className="stat-label">Brand market share</div><div className="stat-value">{data.brands[0]?.name ?? "—"}</div><div className="stat-foot">{data.brands[0] ? `${data.brands[0].share.toFixed(1)}% of revenue` : "No completed sales in this period"}</div></article><article className="card stat"><div className="stat-label">M-Pesa STK success</div><div className="stat-value">{data.mpesaAttemptCount ? `${data.mpesaSuccessRate.toFixed(1)}%` : "—"}</div><div className="stat-foot">{data.mpesaSuccessCount ? `${data.mpesaSuccessCount} successful of ${data.mpesaAttemptCount}` : `${data.mpesaAttemptCount} attempted`}</div></article></div>
      <div className="chart-grid"><section className="card chart-card"><div className="section-head"><div><h2>Revenue trend</h2><span className="subtle" style={{ fontSize: 12 }}>{period[0].toUpperCase() + period.slice(1)} · KES</span></div><span className="chart-legend"><i className="legend-green" /> Revenue</span></div><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trend} margin={{ top: 14, right: 18, left: 4, bottom: 2 }}><defs><linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7AC143" stopOpacity={0.28} /><stop offset="95%" stopColor="#7AC143" stopOpacity={0.02} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" /><XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 10 }} minTickGap={16} /><YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 10 }} tickFormatter={value => value >= 1000 ? `${Math.round(value / 1000)}k` : value} width={36} /><Tooltip formatter={value => money(Number(value))} labelStyle={{ color: "#0f172a" }} contentStyle={{ border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 12 }} /><Area type="monotone" dataKey="revenue" stroke="#7AC143" strokeWidth={3} fill="url(#revenueFill)" activeDot={{ r: 5, strokeWidth: 0 }} /></AreaChart></ResponsiveContainer></div></section>
      <section className="card chart-card"><div className="section-head"><div><h2>Weight by brand</h2><span className="subtle" style={{ fontSize: 12 }}>Cylinder quantities in selected period</span></div><div className="chart-legend"><i className="legend-lime" /> 6 kg <i className="legend-red" /> 13 kg</div></div><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.brandWeights} margin={{ top: 16, right: 14, left: 2, bottom: 4 }} barGap={5}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef2f6" /><XAxis dataKey="brand" tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 10 }} /><YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 10 }} allowDecimals={false} width={30} /><Tooltip contentStyle={{ border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 12 }} /><Bar dataKey="kg6" name="6 kg" fill="#7AC143" radius={[5, 5, 0, 0]} /><Bar dataKey="kg13" name="13 kg" fill="#E31E24" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></section></div>
    </div>
    {brandOpen && <BrandForm onClose={() => setBrandOpen(false)} onSaved={() => window.location.reload()} />}
  </>;
}
