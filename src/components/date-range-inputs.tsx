"use client";

import { useId, useState } from "react";
import { dateShortcuts } from "@/lib/report-period";

const manualPeriods = [["daily", "Specific day"], ["weekly", "Specific week"], ["monthly", "Specific month"], ["yearly", "Specific year"], ["custom", "Custom range"]] as const;

export function DateRangeInputs({ initial, anchor, from, to, allowAll }: {
  initial: string; anchor: string; from: string; to: string; allowAll: boolean;
}) {
  const [choice, setChoice] = useState(initial);
  const periodId = useId();
  return <>
    <div className="form-label">
      <label htmlFor={periodId}>Period</label>
      <select id={periodId} name="period" value={choice} onChange={event => setChoice(event.target.value)}>
        {allowAll && <option value="all">All dates</option>}
        <optgroup label="Quick periods">{dateShortcuts.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>
        <optgroup label="Choose dates">{manualPeriods.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</optgroup>
      </select>
    </div>
    {(choice === "daily" || choice === "weekly") && <label className="form-label">
      {choice === "weekly" ? "Date in week" : "Nairobi date"}<input type="date" name="date" defaultValue={anchor} required />
    </label>}
    {choice === "monthly" && <label className="form-label">Month<input type="month" name="month" defaultValue={anchor.slice(0, 7)} required /></label>}
    {choice === "yearly" && <label className="form-label">Year<input name="year" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={anchor.slice(0, 4)} required /></label>}
    {choice === "custom" && <>
      <label className="form-label">Start date<input type="date" name="from" defaultValue={from} required /></label>
      <label className="form-label">End date<input type="date" name="to" defaultValue={to} required /></label>
    </>}
  </>;
}
