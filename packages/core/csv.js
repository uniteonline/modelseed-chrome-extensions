/**
 * UTF-8 BOM CSV builder compatible with Russian Excel, Google Sheets & LibreOffice.
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab/CR prefix).
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(value, delimiter = ';') {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!str) return '';
  if (FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(delimiter) || str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(columns, rows, { delimiter = ';', includeBom = true } = {}) {
  const header = columns.map((c) => escapeCsvCell(c.label, delimiter)).join(delimiter);
  const body = (rows || []).map((row) =>
    columns.map((c) => escapeCsvCell(row?.[c.key], delimiter)).join(delimiter)
  );
  const content = [header, ...body].join('\r\n');
  return includeBom ? `\uFEFF${content}` : content;
}
