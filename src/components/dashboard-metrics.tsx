import Link from "next/link";
import { formatMinor } from "@/lib/money";

export function MetricCards({ entries }: { entries: { label: string; value: string | number; note?: string }[] }) {
  return <div className="stat-grid phase7-metrics">{entries.map(({ label, value, note }) => <article className="card stat" key={label}>
    <div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div>
    {note && <div className="subtle">{note}</div>}
  </article>)}</div>;
}

export function DashboardTasks({ title, rows }: { title: string; rows: { label: string; href: string; value: string | number }[] }) {
  return <section className="card cash-list dashboard-list">
    <h2>{title}</h2>
    <ul>{rows.map((row, index) => <li key={`${row.href}:${row.label}:${index}`}><Link className="table-link" href={row.href}>{row.label}</Link><strong>{row.value}</strong></li>)}</ul>
    {!rows.length && <p className="subtle">No records in the selected period.</p>}
  </section>;
}

export function RevenueTrend({ values }: { values: [string, number][] }) {
  const maximum = Math.max(1, ...values.map(([, value]) => Math.abs(value)));
  return <section className="card cash-list dashboard-list">
    <h2>Net sales over time</h2>
    {!values.length ? <p className="subtle">No sales or refunds in the selected period.</p> : <ul className="dashboard-trend">
      {values.map(([label, value]) => <li key={label}><span>{label}</span>
        <span className="business-chart-track" aria-hidden="true"><span style={{
          width: `${Math.abs(value) / maximum * 100}%`, backgroundColor: value < 0 ? "var(--huhi-red)" : undefined,
        }} /></span><strong>{formatMinor(value)}</strong>
      </li>)}
    </ul>}
  </section>;
}
