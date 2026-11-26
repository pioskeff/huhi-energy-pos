import type { ReactNode } from "react";
import { DateRangeInputs } from "@/components/date-range-inputs";
import { dateField, dateShortcuts, type ReportFilters, type ReportPeriod } from "@/lib/report-period";

export function DateFilter({ action, period, filters, keep, children, allDates = true, invalid = false, button = "Apply dates" }: {
  action: string; period: ReportPeriod | null; filters: ReportFilters; keep?: string[]; children?: ReactNode;
  allDates?: boolean; invalid?: boolean; button?: string;
}) {
  const today = dateField(period?.now ?? new Date());
  const anchor = period?.query.get("date") ?? today;
  const shortcut = dateShortcuts.find(([key]) => key === filters.period)?.[0];
  const initial = !allDates && (invalid || (!filters.period && !filters.date)) ? "today"
    : period ? shortcut ?? period.type : allDates ? "all" : "today";
  return <>
    <form action={action} className="business-filters date-filter">
      {keep?.map(key => typeof filters[key] === "string" && filters[key] !== "" ? <input key={key} type="hidden" name={key} value={filters[key]} /> : null)}
      <DateRangeInputs key={`${initial}:${period?.start}:${period?.end}`} initial={initial} anchor={anchor}
        from={period?.start ?? today} to={period?.end ?? today} allowAll={allDates} />
      {children}
      <button className="primary" type="submit">{button}</button>
    </form>
    {invalid && <p className="error" role="alert">Those dates are invalid. Showing {allDates ? "all dates" : "today’s activity"}.</p>}
  </>;
}
