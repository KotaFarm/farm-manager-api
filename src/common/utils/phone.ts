/**
 * Mobile numbers for sign-in codes (India and the US only, Dec 2026):
 * stored as E.164 (`+919876543210`, `+15551234567`). An owner may type
 * `98765 43210`, `098765 43210`, `+91 98765-43210` or `+1 (555) 123-4567`;
 * 10 digits alone are taken as Indian (the farms are in India).
 * Null = not a mobile number we can text.
 */
export function normalizePhone(typed: string): string | null {
  const plus = typed.trim().startsWith('+');
  let digits = typed.replace(/\D/g, '');
  if (!plus && digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!plus && digits.length === 10) digits = `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (plus && /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return `+${digits}`;
  return null;
}

/** "+919876543210" → "••••3210": enough for a worker to know which phone, no more. */
export function maskPhone(e164: string): string {
  return `••••${e164.slice(-4)}`;
}
