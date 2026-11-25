const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

export function nairobiDateParts(date: Date) {
  const local = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth(),
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
  };
}

export function nairobiMidnightUtc(year: number, month: number, day = 1) {
  return new Date(Date.UTC(year, month, day) - NAIROBI_OFFSET_MS);
}

export function nairobiDateCode(date = new Date()) {
  const { year, month, day } = nairobiDateParts(date);
  return `${year}${String(month + 1).padStart(2, "0")}${String(day).padStart(2, "0")}`;
}
