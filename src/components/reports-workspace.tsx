"use client";

import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";

type Report = {
  type: string; year: number; revenue: number; salesCount: number; cylinders: number; refillCylinders: number; outrightCylinders: number;
  weightSplit: { kg6: number; kg13: number; kg50: number }; monthly: { month: number; label: string; revenue: number; sales: number; cylinders: number; growthRate: number | null }[];
  quarterly: { quarter: string; revenue: number; cylinders: number }[];
  brands: { name: string; revenue: number; cylinders: number; kg6: number; kg13: number; kg50: number; share: number }[];
  workers: { name: string; sales: number; revenue: number; cylinders: number }[];
  topClients: { name: string; phone: string; sales: number; revenue: number }[];
  stockVariance: { full: number; empty: number; auditCount: number; pendingCount: number };
  insights: string[];
};
const money = (amount: number) => `KES ${amount.toLocaleString("en-KE")}`;
const currentYear = new Date().getFullYear();

export function ReportsWorkspace() {
  const [type, setType] = useState<"q4" | "yearly">("yearly");
  const [year, setYear] = useState(currentYear);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/reports?type=${type}&year=${year}`, { cache: "no-store" }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not create this report.");
      if (active) setReport(data);
    }).catch(caught => { if (active) setError(caught instanceof Error ? caught.message : "Could not create this report."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [type, year]);

  function exportCsv() {
    if (!report) return;
    const rows: (string | number | null)[][] = [["HUHI Energy", `${type === "q4" ? "Q4" : "Yearly"} report`, year], [], ["Monthly breakdown"], ["Month", "Revenue KES", "Sales", "Cylinders", "MoM growth %"], ...report.monthly.map(row => [row.label, row.revenue, row.sales, row.cylinders, row.growthRate === null ? "" : row.growthRate.toFixed(1)])];
    rows.push([], ["Quarterly summary"], ["Quarter", "Revenue KES", "Cylinders"], ...report.quarterly.map(row => [row.quarter, row.revenue, row.cylinders]));
    rows.push([], ["Brand performance"], ["Brand", "Revenue KES", "Revenue share %", "Cylinders", "6 kg", "13 kg", "50 kg"], ...report.brands.map(row => [row.name, row.revenue, row.share.toFixed(1), row.cylinders, row.kg6, row.kg13, row.kg50]));
    rows.push([], ["Worker leaderboard"], ["Worker", "Sales", "Revenue KES", "Cylinders"], ...report.workers.map(row => [row.name, row.sales, row.revenue, row.cylinders]));
    rows.push([], ["Top clients"], ["Client", "Phone", "Sales", "Revenue KES"], ...report.topClients.map(row => [row.name, row.phone, row.sales, row.revenue]));
    rows.push([], ["Stock variance"], ["Audits", "Pending counts", "Full adjustment", "Empty adjustment"], [report.stockVariance.auditCount, report.stockVariance.pendingCount, report.stockVariance.full, report.stockVariance.empty]);
    const csv = rows.map(row => row.map(cell => { const value = String(cell ?? ""); return `"${value.replaceAll('"', '""')}"`; }).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `huhi-${type}-${year}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <section className="content reports-content"><div className="page-title-row report-actions"><div><div className="eyebrow">Phase 4 · Reporting</div><h1 className="page-title">Reports center</h1><p className="subtle">Performance, brand mix, worker results, and stock variances.</p></div><div className="report-buttons"><button className="secondary" onClick={() => window.print()} disabled={!report}><Printer size={16} /> Print / Export PDF</button><button className="primary" onClick={exportCsv} disabled={!report}><Download size={16} /> Export CSV</button></div></div>
    <div className="report-controls"><div className="period-switch"><button className={type === "q4" ? "active" : ""} onClick={() => { setLoading(true); setError(""); setType("q4"); }}>Q4 performance</button><button className={type === "yearly" ? "active" : ""} onClick={() => { setLoading(true); setError(""); setType("yearly"); }}>Full year analysis</button></div><label className="year-control">Calendar year<input type="number" min="2000" max="2100" value={year} onChange={event => { setLoading(true); setError(""); setYear(Math.min(2100, Math.max(2000, Number(event.target.value) || currentYear))); }} /></label></div>
    {error && <div className="inline-alert error-alert">{error}</div>}{loading && <div className="report-loading">Building report…</div>}
    {report && <div className="report-print-area"><div className="report-print-heading"><div className="eyebrow">HUHI Energy · {report.year}</div><h2>{type === "q4" ? `Q4 Performance Report · ${report.year}` : `Full Year Analysis · ${report.year}`}</h2><p>Completed sales only · KES · Calendar year</p></div>
      <div className="stat-grid report-kpis"><article className="card stat"><div className="stat-label">Revenue</div><div className="stat-value">{money(report.revenue)}</div></article><article className="card stat"><div className="stat-label">Completed sales</div><div className="stat-value">{report.salesCount}</div></article><article className="card stat"><div className="stat-label">Cylinders sold</div><div className="stat-value">{report.cylinders}</div><div className="stat-foot">{report.refillCylinders} refill · {report.outrightCylinders} outright</div></article><article className="card stat"><div className="stat-label">Size split</div><div className="stat-value">{report.weightSplit.kg6} / {report.weightSplit.kg13} / {report.weightSplit.kg50}</div><div className="stat-foot">6 kg / 13 kg / 50 kg cylinders</div></article></div>
      {type === "yearly" && <section className="card report-section"><div className="section-head"><div><h2>Quarterly comparison</h2><span className="subtle" style={{ fontSize: 12 }}>Revenue and cylinder volume by quarter</span></div></div><div className="table-wrap"><table><thead><tr><th>Quarter</th><th>Revenue</th><th>Cylinders</th></tr></thead><tbody>{report.quarterly.map(row => <tr key={row.quarter}><td>{row.quarter}</td><td>{money(row.revenue)}</td><td>{row.cylinders}</td></tr>)}</tbody></table></div></section>}
      <section className="card report-section"><div className="section-head"><div><h2>Monthly breakdown</h2><span className="subtle" style={{ fontSize: 12 }}>Revenue trend and month-over-month change</span></div></div><div className="table-wrap"><table><thead><tr><th>Month</th><th>Revenue</th><th>Sales</th><th>Cylinders</th><th>MoM change</th></tr></thead><tbody>{report.monthly.map(row => <tr key={row.month}><td>{row.label}</td><td>{money(row.revenue)}</td><td>{row.sales}</td><td>{row.cylinders}</td><td>{row.growthRate === null ? "—" : <span className={row.growthRate < 0 ? "delta-negative" : "delta-positive"}>{row.growthRate > 0 ? "+" : ""}{row.growthRate.toFixed(1)}%</span>}</td></tr>)}</tbody></table></div></section>
      <div className="report-two-col"><section className="card report-section"><div className="section-head"><div><h2>Brand performance</h2><span className="subtle" style={{ fontSize: 12 }}>Revenue share and sizes</span></div></div><div className="table-wrap"><table><thead><tr><th>Brand</th><th>Share</th><th>Revenue</th><th>6 kg</th><th>13 kg</th><th>50 kg</th></tr></thead><tbody>{report.brands.map(row => <tr key={row.name}><td>{row.name}</td><td>{row.share.toFixed(1)}%</td><td>{money(row.revenue)}</td><td>{row.kg6}</td><td>{row.kg13}</td><td>{row.kg50}</td></tr>)}{!report.brands.length && <tr><td colSpan={6} className="subtle">No sales in this period.</td></tr>}</tbody></table></div></section><section className="card report-section"><div className="section-head"><div><h2>Worker leaderboard</h2><span className="subtle" style={{ fontSize: 12 }}>Ranked by recorded revenue</span></div></div><div className="table-wrap"><table><thead><tr><th>Worker</th><th>Sales</th><th>Cylinders</th><th>Revenue</th></tr></thead><tbody>{report.workers.map(row => <tr key={row.name}><td>{row.name}</td><td>{row.sales}</td><td>{row.cylinders}</td><td>{money(row.revenue)}</td></tr>)}</tbody></table></div></section></div>
      <div className="report-two-col"><section className="card report-section"><div className="section-head"><div><h2>Top 10 clients</h2><span className="subtle" style={{ fontSize: 12 }}>Ranked by completed revenue</span></div></div><div className="table-wrap"><table><thead><tr><th>Client</th><th>Phone</th><th>Sales</th><th>Revenue</th></tr></thead><tbody>{report.topClients.map(row => <tr key={row.phone}><td>{row.name}</td><td>{row.phone}</td><td>{row.sales}</td><td>{money(row.revenue)}</td></tr>)}</tbody></table></div></section><section className="card report-section"><div className="section-head"><div><h2>Stock variance summary</h2><span className="subtle" style={{ fontSize: 12 }}>{report.stockVariance.auditCount} physical audits · {report.stockVariance.pendingCount} awaiting review</span></div></div><div className="variance-summary-grid"><article><span>Full cylinders · net adjustments</span><strong className={report.stockVariance.full < 0 ? "delta-negative" : "delta-positive"}>{report.stockVariance.full > 0 ? "+" : ""}{report.stockVariance.full}</strong></article><article><span>Empty shells · net adjustments</span><strong className={report.stockVariance.empty < 0 ? "delta-negative" : "delta-positive"}>{report.stockVariance.empty > 0 ? "+" : ""}{report.stockVariance.empty}</strong></article></div></section></div>
      <section className="card report-section executive-insights"><div className="section-head"><div><h2>Executive insights</h2><span className="subtle" style={{ fontSize: 12 }}>Automatically generated from completed sales</span></div></div><ul>{report.insights.map((insight, index) => <li key={index}>{insight}</li>)}</ul></section>
    </div>}
  </section>;
}
