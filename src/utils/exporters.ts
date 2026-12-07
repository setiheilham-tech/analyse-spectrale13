export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val);
    if (/[",;\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))];
  // UTF-8 BOM for direct Excel French accent compatibility
  downloadTextFile(filename, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}

export function exportRowsToExcelHtml(
  filename: string,
  sheetTitle: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escapeHtml = (val: string | number) =>
    String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const headerCells = headers
    .map(
      (h) =>
        `<th style="background:#1e3a8a;color:#ffffff;font-weight:bold;padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(h)}</th>`
    )
    .join('');

  const bodyRows = rows
    .map(
      (row, idx) =>
        `<tr style="background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">${row
          .map((cell) => `<td style="padding:5px 10px;border:1px solid #cbd5e1;">${escapeHtml(cell)}</td>`)
          .join('')}</tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="UTF-8" /></head>
<body>
  <h3>${escapeHtml(sheetTitle)}</h3>
  <table border="1" cellspacing="0" cellpadding="0">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`;

  downloadTextFile(filename, '\uFEFF' + html, 'application/vnd.ms-excel;charset=utf-8');
}

export function downloadCanvasPng(canvas: HTMLCanvasElement | null, filename: string): void {
  if (!canvas) return;
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
