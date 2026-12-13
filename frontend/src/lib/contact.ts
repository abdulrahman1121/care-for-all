// Phone and email checks for the people form. firestore.rules checks the same patterns again,
// because the form only helps the person; the rules are what really protect the data.

/* Keeps only the digits. US and Canada numbers (+1) are 11 digits, anything else is at most 15. */
export function phoneDigits(text: string): string {
  const digits = text.replace(/\D/g, "");
  return digits.startsWith("1") ? digits.slice(0, 11) : digits.slice(0, 15);
}

/* Shows digits the way people read them: +1 numbers get dashes (1-206-987-1243), other countries stay as typed. */
export function formatPhone(digits: string): string {
  if (!digits.startsWith("1")) return digits;
  return [digits.slice(0, 1), digits.slice(1, 4), digits.slice(4, 7), digits.slice(7, 11)]
    .filter((part) => part.length > 0)
    .join("-");
}

/* The number as we store it ("+12069871243"), or null if it is not a complete, valid number. */
export function toStoredPhone(text: string): string | null {
  const digits = phoneDigits(text);
  const valid = digits.startsWith("1") ? /^1[2-9][0-9]{9}$/.test(digits) : /^[2-9][0-9]{7,14}$/.test(digits);
  return valid ? `+${digits}` : null;
}

/* Ten digits that do not start with 1 are most likely a US number typed without its country code (but could be real). */
export function looksLikeMissingCountryCode(text: string): boolean {
  const digits = phoneDigits(text);
  return digits.length === 10 && !digits.startsWith("1");
}

/* "Looks like an email": something, one @, something, a dot, something. It can't tell if the address really exists. */
export function isEmailShaped(text: string): boolean {
  return text.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);
}