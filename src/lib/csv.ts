/**
 * CSV writing (RFC 4180 quoting) that is safe to open in a spreadsheet.
 *
 * CSV injection: a text cell that starts with `=`, `+`, `-` or `@` (or a tab / carriage return) can be run as a
 * formula by Excel or Sheets. Such text is prefixed with a single quote, so it is shown as text. Numbers never
 * come through this path as text: a number cell is written as digits only.
 */
export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = String(value).replace(/\u0000/g, "");
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Header row plus data rows, CRLF line ends, UTF-8 byte order mark so Excel reads non-English text correctly. */
export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
