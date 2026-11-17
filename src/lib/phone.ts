export function normalizeKenyanPhone(input: string): string {
  const digits = input.replace(/\D/g, "");
  let normalized = digits;
  if (digits.startsWith("0")) normalized = `254${digits.slice(1)}`;
  else if (digits.startsWith("254")) normalized = digits;
  else if (digits.startsWith("7") || digits.startsWith("1")) normalized = `254${digits}`;

  if (!/^254[17]\d{8}$/.test(normalized)) {
    throw new Error("Enter a valid Kenyan mobile number, such as 0712345678.");
  }
  return normalized;
}
