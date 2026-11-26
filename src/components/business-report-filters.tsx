"use client";

import { useState } from "react";

const periods = ["daily", "weekly", "monthly", "yearly", "custom"];
export const rankingLabels = { revenue: "Net revenue", units: "Cylinders", kg: "Kilograms", orders: "Purchase frequency", profit: "Gross profit" };

export function BusinessReportFilters({ type, date, from, to, rank, share }: {
  type: string; date: string; from: string; to: string; rank: string; share: string;
}) {
  const [selected, setSelected] = useState(type);
  return (
    <form action="/dashboard/reports" className="business-filters report-controls">
      <label className="form-label">Period<select name="period" value={selected} onChange={event => setSelected(event.target.value)}>
        {periods.map(period => <option key={period} value={period}>{period[0].toUpperCase() + period.slice(1)}</option>)}
      </select></label>
      {selected === "custom" ? <>
        <label className="form-label">Start date<input type="date" name="from" defaultValue={from} required /></label>
        <label className="form-label">End date<input type="date" name="to" defaultValue={to} required /></label>
      </> : <label className="form-label">{selected === "daily" ? "Nairobi date" : "Date in period"}
        <input type="date" name="date" defaultValue={date} required />
      </label>}
      <label className="form-label">Rank customers by<select name="rank" defaultValue={rank}>
        {Object.entries(rankingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="form-label">Brand share by<select name="share" defaultValue={share}>
        <option value="revenue">Net revenue</option><option value="units">Cylinders</option><option value="kg">Kilograms</option>
      </select></label>
      <button className="primary" type="submit">Run report</button>
    </form>
  );
}
