/**
 * Turns one report model into CSV, XLSX or PDF. Pure functions (no I/O) so they are unit tested.
 * XLSX is written directly (a zip of a few XML parts via fflate) to avoid heavy spreadsheet
 * libraries with vulnerable dependencies; only what the reports need is supported.
 */
import { strToU8, zipSync } from 'fflate';
import PDFDocument from 'pdfkit';

export type ColumnType = 'text' | 'money' | 'number' | 'datetime';
export type Cell = string | number | Date | null | undefined;

export interface Column {
  key: string;
  header: string;
  type?: ColumnType;
  /** Relative width (PDF) and character width (XLSX). Default 12. */
  width?: number;
}

export interface Report {
  title: string;
  /** Usually the auction name. */
  subtitle?: string;
  /** Key facts printed above the table (XLSX and PDF only; CSV stays a plain table). */
  summary?: [string, string][];
  columns: Column[];
  rows: Record<string, Cell>[];
  /** PDF: print a heading whenever this column's value changes (rows must be sorted by it). */
  groupBy?: string;
}

export type Format = 'csv' | 'xlsx' | 'pdf';
export const FORMATS: Record<Format, { mime: string; ext: string }> = {
  csv: { mime: 'text/csv; charset=utf-8', ext: 'csv' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  pdf: { mime: 'application/pdf', ext: 'pdf' },
};

export const TIME_ZONE = 'Asia/Kolkata';

/** "2026-12-21 14:43" in Indian time. */
export function formatDateTime(d: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
/** Indian digit grouping. PDF uses "Rs" because the built-in PDF fonts have no rupee sign. */
export const formatMoney = (n: number, symbol = '₹') => `${n < 0 ? '−' : ''}${symbol}${inr.format(Math.abs(n))}`;

// ---------- CSV ----------

/** Cells a spreadsheet would run as a formula get a leading apostrophe (CSV injection). */
export function csvSafe(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function csvCell(value: Cell, type: ColumnType = 'text'): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDateTime(value);
  if (typeof value === 'number' && type !== 'text') return String(value);
  const s = csvSafe(String(value));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(report: Report): Buffer {
  const lines = [report.columns.map((c) => csvCell(c.header)).join(',')];
  for (const row of report.rows) lines.push(report.columns.map((c) => csvCell(row[c.key], c.type)).join(','));
  // BOM so Excel opens UTF-8 (₹, non-English names) correctly.
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

// ---------- XLSX ----------

const xmlEscape = (s: string) =>
  s
    // Characters XML 1.0 does not allow.
    // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Style ids in styles.xml: 0 normal, 1 header, 2 whole number with grouping, 3 title, 4 muted. */
const STYLE = { normal: 0, header: 1, number: 2, title: 3, muted: 4 } as const;

function xlsxCell(ref: string, value: Cell, type: ColumnType = 'text', style?: number): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && (type === 'money' || type === 'number')) {
    return `<c r="${ref}" s="${style ?? STYLE.number}"><v>${value}</v></c>`;
  }
  const text = value instanceof Date ? formatDateTime(value) : String(value);
  return `<c r="${ref}" t="inlineStr"${style !== undefined ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
}

export function toXlsx(report: Report): Buffer {
  const rows: string[] = [];
  let r = 0;
  const addRow = (cells: string) => {
    r++;
    rows.push(`<row r="${r}">${cells}</row>`);
  };
  addRow(xlsxCell(`A${r + 1}`, report.title, 'text', STYLE.title));
  if (report.subtitle) addRow(xlsxCell(`A${r + 1}`, report.subtitle, 'text', STYLE.muted));
  addRow(xlsxCell(`A${r + 1}`, `Generated ${formatDateTime(new Date())} (IST)`, 'text', STYLE.muted));
  for (const [label, value] of report.summary ?? []) addRow(xlsxCell(`A${r + 1}`, label, 'text', STYLE.header) + xlsxCell(`B${r + 1}`, value));
  addRow('');
  const headerRow = r + 1;
  addRow(report.columns.map((c, i) => xlsxCell(`${columnLetter(i)}${headerRow}`, c.header, 'text', STYLE.header)).join(''));
  for (const row of report.rows) {
    const n = r + 1;
    addRow(report.columns.map((c, i) => xlsxCell(`${columnLetter(i)}${n}`, row[c.key], c.type)).join(''));
  }
  const lastCol = columnLetter(Math.max(0, report.columns.length - 1));
  const cols = report.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 14}" customWidth="1"/>`).join('');

  const sheet =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${rows.join('')}</sheetData>` +
    `<autoFilter ref="A${headerRow}:${lastCol}${Math.max(headerRow, r)}"/>` +
    '</worksheet>';

  const sheetName = xmlEscape(report.title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Report');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>` +
        `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName.replace(/'/g, "''")}'!$A$${headerRow}:$${lastCol}$${Math.max(headerRow, r)}</definedName></definedNames>` +
        '</workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>',
    ),
    'xl/styles.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="4">' +
        '<font><sz val="11"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="14"/><name val="Calibri"/></font>' +
        '<font><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>' +
        '</fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="5">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
        '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '</cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  };
  return Buffer.from(zipSync(files, { level: 6 }));
}

// ---------- PDF ----------

/** The standard PDF fonts cover Western European text; anything else is replaced, not mangled. */
const pdfText = (s: string) => s.replace(/₹/g, 'Rs ').replace(/−/g, '-').replace(/[^\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '?');

function pdfCell(value: Cell, type: ColumnType = 'text'): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDateTime(value);
  if (typeof value === 'number' && type === 'money') return pdfText(formatMoney(value, 'Rs '));
  if (typeof value === 'number' && type === 'number') return inr.format(value);
  return pdfText(String(value));
}

export function toPdf(report: Report, footer = 'ShuttleX'): Promise<Buffer> {
  const landscape = report.columns.length > 6;
  const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 36, bufferPages: true, info: { Title: report.title, Creator: 'ShuttleX' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const usable = doc.page.width - left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom - 20;
  const weights = report.columns.map((c) => c.width ?? 12);
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * usable);
  const rowH = 16;

  doc.font('Helvetica-Bold').fontSize(16).fillColor('#0f172a').text(pdfText(report.title));
  if (report.subtitle) doc.font('Helvetica').fontSize(10).fillColor('#475569').text(pdfText(report.subtitle));
  doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(`Generated ${formatDateTime(new Date())} (IST)`);
  if (report.summary?.length) {
    doc.moveDown(0.5).fontSize(9).fillColor('#0f172a');
    for (const [label, value] of report.summary) doc.font('Helvetica-Bold').text(`${pdfText(label)}: `, { continued: true }).font('Helvetica').text(pdfText(value));
  }
  doc.moveDown(0.8);

  let y = doc.y;
  const drawRow = (cells: string[], opts: { header?: boolean; shade?: boolean }) => {
    if (opts.header || opts.shade) doc.rect(left, y, usable, rowH).fill(opts.header ? '#e2e8f0' : '#f8fafc');
    doc.font(opts.header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#0f172a');
    let x = left;
    cells.forEach((text, i) => {
      const type = report.columns[i].type;
      const right = !opts.header && (type === 'money' || type === 'number');
      doc.text(text, x + 3, y + 4, { width: widths[i] - 6, height: rowH - 4, ellipsis: true, lineBreak: false, align: right ? 'right' : 'left' });
      x += widths[i];
    });
    y += rowH;
  };
  const header = () => drawRow(report.columns.map((c) => pdfText(c.header)), { header: true });
  const ensureRoom = (needed: number) => {
    if (y + needed > bottom) {
      doc.addPage();
      y = doc.page.margins.top;
      header();
    }
  };

  header();
  let group: string | null = null;
  report.rows.forEach((row, i) => {
    if (report.groupBy) {
      const g = String(row[report.groupBy] ?? '');
      if (g !== group) {
        group = g;
        ensureRoom(rowH * 2 + 6);
        y += 4;
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#166534').text(pdfText(g), left, y + 2, { width: usable, lineBreak: false });
        y += rowH;
      }
    }
    ensureRoom(rowH);
    drawRow(report.columns.map((c) => pdfCell(row[c.key], c.type)), { shade: i % 2 === 1 });
  });
  if (report.rows.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(9).fillColor('#64748b').text('Nothing to show yet.', left, y + 6);
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#94a3b8')
      .text(`${pdfText(footer)} · page ${i + 1} of ${range.count}`, left, doc.page.height - doc.page.margins.bottom - 8, { width: usable, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

export function render(report: Report, format: Format): Promise<Buffer> {
  if (format === 'csv') return Promise.resolve(toCsv(report));
  if (format === 'xlsx') return Promise.resolve(toXlsx(report));
  return toPdf(report, `ShuttleX · ${report.subtitle ?? report.title}`);
}
