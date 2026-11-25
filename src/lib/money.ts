export const MAX_MONEY_MINOR = 2_147_483_647;

export function parseKes(value: string) {
  const trimmed = value.trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return minor <= MAX_MONEY_MINOR ? minor : null;
}

export function formatMinor(minor: number) {
  return `KES ${(minor / 100).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
