/**
 * Removes secrets and payment card numbers from text before it leaves the platform.
 * Minimum-necessary data handling: prompts must never carry credentials or card data.
 */
const SECRET_PATTERNS: RegExp[] = [
  /dtz_sk_[A-Za-z0-9_-]+/gi, // DigiTechzo server keys
  /\b(?:sk|rk|pk)[-_](?:live|test)[-_][A-Za-z0-9]{8,}/g, // Stripe-style
  /\bsk-[A-Za-z0-9_-]{16,}/g, // common provider key shape
  /\brzp_(?:live|test)_[A-Za-z0-9]+/g, // Razorpay
  /\bwhsec_[A-Za-z0-9]+/g,
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google API key shape
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, // GitHub tokens
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, // JWT
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*\S+/gi,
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

/**
 * Finds card numbers inside runs of digits separated by spaces, dashes, dots or newlines.
 * A candidate must start and end on a digit-group boundary, so an order number glued in front
 * of a card cannot hide it, while arbitrary slices of a long unseparated number (ids,
 * timestamps) are not mistaken for cards. Only the card's own span is replaced.
 */
function redactCards(text: string, onHit: () => void): string {
  return text.replace(/\d(?:[\s.\-]*\d){12,}/g, (run) => {
    const pos: number[] = [];
    for (let i = 0; i < run.length; i++) if (run.charCodeAt(i) >= 48 && run.charCodeAt(i) <= 57) pos.push(i);
    const digits = pos.map((p) => run[p]).join("");
    const isSep = (idx: number) => run.charCodeAt(idx) < 48 || run.charCodeAt(idx) > 57;
    const startOk = (k: number) => k === 0 || pos[k]! - pos[k - 1]! > 1 || isSep(pos[k]! - 1);
    const endOk = (k: number) => k === pos.length - 1 || pos[k + 1]! - pos[k]! > 1;
    let out = "";
    let cursor = 0;
    let i = 0;
    while (i + 13 <= digits.length) {
      let hit = 0;
      if (startOk(i)) {
        for (let len = Math.min(19, digits.length - i); len >= 13; len--) {
          if (endOk(i + len - 1) && luhn(digits.slice(i, i + len))) {
            hit = len;
            break;
          }
        }
      }
      if (hit) {
        out += run.slice(cursor, pos[i]) + "[REDACTED_CARD]";
        cursor = pos[i + hit - 1]! + 1;
        i += hit;
        onHit();
      } else {
        i++;
      }
    }
    return out + run.slice(cursor);
  });
}

export function redact(text: string): { text: string; redactions: number } {
  let count = 0;
  // Fullwidth digits (０-９) would otherwise slip past the digit scan.
  let out = text.replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, () => {
      count++;
      return "[REDACTED]";
    });
  }
  out = redactCards(out, () => count++);
  return { text: out, redactions: count };
}
