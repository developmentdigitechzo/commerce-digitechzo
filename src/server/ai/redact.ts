/**
 * Removes secrets and payment card numbers from text before it leaves the platform.
 * Minimum-necessary data handling: prompts must never carry credentials or card data.
 */
const SECRET_PATTERNS: RegExp[] = [
  /dtz_sk_[A-Za-z0-9_-]+/g, // DigiTechzo server keys
  /\bsk-[A-Za-z0-9_-]{16,}/g, // common provider key shape
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google API key shape
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

function luhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function redact(text: string): { text: string; redactions: number } {
  let count = 0;
  let out = text;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, () => {
      count++;
      return "[REDACTED]";
    });
  }
  out = out.replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => {
    const digits = m.replace(/[ -]/g, "");
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) {
      count++;
      return "[REDACTED_CARD]";
    }
    return m;
  });
  return { text: out, redactions: count };
}
