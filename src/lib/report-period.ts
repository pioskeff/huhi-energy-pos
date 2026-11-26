import { nairobiDateCode, nairobiDateParts, nairobiMidnightUtc } from "@/lib/business-time";

export const reportPeriods = ["daily", "weekly", "monthly", "yearly", "custom"] as const;
type PeriodName = typeof reportPeriods[number];
export type ReportFilters = Record<string, string | string[] | undefined>;

const dayMs = 86_400_000;
export const dateShortcuts = [
  ["today", "Today"], ["yesterday", "Yesterday"], ["this-week", "This week"], ["last-week", "Last week"],
  ["this-month", "This month"], ["last-month", "Last month"], ["this-year", "This year"], ["last-year", "Last year"],
] as const;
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
  const choice = filters.period ?? "daily";
  const shortcut = dateShortcuts.find(([key]) => key === choice)?.[0];
  const today = parseDate(dateField(now))!;
  const local = nairobiDateParts(now);
  const shortcutType = shortcut?.endsWith("-week") ? "weekly" : shortcut?.endsWith("-month") ? "monthly" : shortcut?.endsWith("-year") ? "yearly" : "daily";
  const type = shortcut ? shortcutType : choice;
  if (!reportPeriods.includes(type as PeriodName)) return null;
  const shortcutDate = shortcut === "yesterday" || shortcut === "last-week"
    ? new Date(today.getTime() - (shortcut === "yesterday" ? 1 : 7) * dayMs)
    : shortcut === "last-month" ? nairobiMidnightUtc(local.year, local.month - 1)
    : shortcut === "last-year" ? nairobiMidnightUtc(local.year - 1, 0) : today;
  const monthDate = typeof filters.month === "string" && /^\d{4}-\d{2}$/.test(filters.month) ? `${filters.month}-01` : "";
  const yearDate = typeof filters.year === "string" && /^\d{4}$/.test(filters.year) ? `${filters.year}-01-01` : "";
  const anchor = shortcut ? shortcutDate : parseDate(
    (type === "monthly" && filters.month !== undefined ? monthDate
      : type === "yearly" && filters.year !== undefined ? yearDate
      : filters.date ?? dateField(now)),
  );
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
  const pending = until > new Date(today.getTime() + dayMs);
  const query = new URLSearchParams({ period: String(type), date: dateField(anchor), from: start, to: end });
  return { type: type as PeriodName, start, end, from, until, effectiveEnd, pending, now, query };
}

export type ReportPeriod = NonNullable<ReturnType<typeof reportPeriod>>;

export function recordDateFilter(filters: ReportFilters, now = new Date()) {
  const allDates = filters.period === "all" || !["period", "date", "from", "to", "month", "year"].some(key => filters[key] !== undefined);
  const period = allDates ? null : reportPeriod(filters, now);
  return {
    period, invalid: !allDates && !period, params: period?.query,
    range: period ? { gte: period.from, lt: period.effectiveEnd } : undefined,
  };
}

export function saleDateFilter(range?: { gte: Date; lt: Date }) {
  return range ? { OR: [{ completedAt: range }, { completedAt: null, createdAt: range }] } : {};
}

export function dateHref(path: string, dates?: URLSearchParams, fields: Record<string, string> = {}) {
  const params = new URLSearchParams(dates);
  for (const [key, value] of Object.entries(fields)) if (value) params.set(key, value);
  return params.size ? `${path}?${params}` : path;
}

export function reportExportPeriod(filters: ReportFilters) {
  if (filters.generated === undefined) return reportPeriod(filters);
  if (typeof filters.generated !== "string") return null;
  const now = new Date(filters.generated);
  if (!Number.isFinite(now.getTime()) || now > new Date() || now.toISOString() !== filters.generated) return null;
  return reportPeriod(filters, now);
}
