import { nairobiDateCode, nairobiDateParts, nairobiMidnightUtc } from "@/lib/business-time";

export const reportPeriods = ["daily", "weekly", "monthly", "yearly", "custom"] as const;
type PeriodName = typeof reportPeriods[number];
export type ReportFilters = Record<string, string | string[] | undefined>;

const dayMs = 86_400_000;
export function dateField(date: Date) {
  return nairobiDateCode(date).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
}

function parseDate(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = nairobiMidnightUtc(y, m - 1, d);
  return dateField(date) === value ? date : null;
}

export function reportPeriod(filters: ReportFilters, now = new Date()) {
  const type = filters.period ?? "daily";
  if (!reportPeriods.includes(type as PeriodName)) return null;
  const anchor = parseDate(filters.date ?? dateField(now));
  if (!anchor) return null;
  const { year, month } = nairobiDateParts(anchor);
  let from = anchor;
  let until = new Date(anchor.getTime() + dayMs);

  if (type === "weekly") {
    const weekday = new Date(anchor.getTime() + 3 * 3600_000).getUTCDay();
    from = new Date(anchor.getTime() - ((weekday + 6) % 7) * dayMs);
    until = new Date(from.getTime() + 6 * dayMs);
  } else if (type === "monthly" || type === "yearly") {
    from = nairobiMidnightUtc(year, type === "yearly" ? 0 : month);
    until = type === "yearly" ? nairobiMidnightUtc(year + 1, 0) : nairobiMidnightUtc(year, month + 1);
  } else if (type === "custom") {
    const first = parseDate(filters.from);
    const last = parseDate(filters.to);
    if (!first || !last || first > last) return null;
    from = first;
    until = new Date(last.getTime() + dayMs);
  }
  const start = dateField(from);
  const end = dateField(new Date(until.getTime() - dayMs));
  const effectiveEnd = new Date(Math.min(until.getTime(), now.getTime()));
  const pending = until > new Date(parseDate(dateField(now))!.getTime() + dayMs);
  const query = new URLSearchParams({ period: String(type), date: dateField(anchor), from: start, to: end });
  return { type: type as PeriodName, start, end, from, until, effectiveEnd, pending, now, query };
}

export type ReportPeriod = NonNullable<ReturnType<typeof reportPeriod>>;

export function reportExportPeriod(filters: ReportFilters) {
  if (filters.generated === undefined) return reportPeriod(filters);
  if (typeof filters.generated !== "string") return null;
  const now = new Date(filters.generated);
  if (!Number.isFinite(now.getTime()) || now > new Date() || now.toISOString() !== filters.generated) return null;
  return reportPeriod(filters, now);
}
