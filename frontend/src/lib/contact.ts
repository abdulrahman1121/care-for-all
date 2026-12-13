import { DIAL_CODES } from "./countries.ts";

// Phone and email checks for the people form. firestore.rules checks the same patterns again,
// because the form only helps the person; the rules are what really protect the data.

/* Keeps only the digits of what was typed. Nothing is cut off: too many digits are reported, never dropped. */
export function nationalDigits(text: string): string {
  return text.replace(/\D/g, "");
}

/*
  The most digits that can come after the country code. A +1 number (US, Canada and the Caribbean plan) has exactly
  10. Everywhere else the whole number, country code included, is at most 15 digits. "" is the picker's "Other",
  where the person types the code themselves, so all 15 are available.
*/
export function maxNationalDigits(code: string): number {
  return code === "1" ? 10 : 15 - code.length;
}

export function tooManyDigits(code: string, text: string): boolean {
  return nationalDigits(text).length > maxNationalDigits(code);
}

/* Shows +1 numbers the way people read them (206-987-1243); other countries stay as plain digits. Nothing is cut. */
export function formatNational(code: string, digits: string): string {
  if (code !== "1") return digits;
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)].filter((part) => part.length > 0).join("-");
}

/* A stored number ("+12069871243") written for people to read ("+1 206-987-1243"). Anything we can't split is shown as stored. */
export function formatStoredPhone(stored: string): string {
  const parts = splitStoredPhone(stored);
  return parts ? `+${parts.code} ${formatNational(parts.code, parts.national)}` : stored;
}

/* Splits a stored number ("+442071234567") into its calling code and the rest, or null if it has no known code. */
export function splitStoredPhone(stored: string): { code: string; national: string } | null {
  if (!/^\+[0-9]+$/.test(stored)) return null;
  const digits = stored.slice(1);
  for (let length = 1; length <= 3; length++) {
    const code = digits.slice(0, length);
    if (DIAL_CODES.has(code) && digits.length > length) return { code, national: digits.slice(length) };
  }
  return null;
}

/* The number as we store it ("+12069871243") for this country code, or null if it is not a complete, valid number. */
export function toStoredPhone(code: string, text: string): string | null {
  const digits = nationalDigits(text);
  const full = code + digits;
  const valid = code === "1" ? /^[2-9][0-9]{9}$/.test(digits) : /^[2-9][0-9]{7,14}$/.test(full);
  return valid ? `+${full}` : null;
}

/*
  What the person most likely meant. A number typed or pasted with a leading "+" carries its own country code, so the
  country follows it ("+44 7911 123456" becomes country code 44). A US number typed with its usual leading 1
  ("1-206-987-1243") loses that 1, because the picker already says +1. Anything else is left exactly as typed.
*/
export function interpretTypedPhone(code: string, text: string): { code: string; text: string } {
  const digits = nationalDigits(text);
  if (digits.length === 0) return { code, text };
  if (text.trim().startsWith("+")) {
    const parts = splitStoredPhone(`+${digits}`);
    return parts ? { code: parts.code, text: parts.national } : { code: "", text: digits };
  }
  if (code === "1" && digits.length === 11 && digits.startsWith("1")) return { code, text: digits.slice(1) };
  return { code, text };
}

/* "Looks like an email": something, one @, something, a dot, something. It can't tell if the address really exists. */
export function isEmailShaped(text: string): boolean {
  return text.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);
}