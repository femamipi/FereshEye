const FORMULA_PREFIX = /^[\t\r\n ]*[=+\-@]/;

export function encodeCsv(
  headers: readonly string[],
  rows: readonly (readonly (boolean | number | string | null)[])[],
): string {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => {
      if (row.length !== headers.length) {
        throw new Error('CSV row width does not match header width');
      }
      return row.map(csvCell).join(',');
    }),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

function csvCell(value: boolean | number | string | null): string {
  let text = value === null ? '' : String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
