import { strFromU8, unzipSync } from 'fflate';
import { columnLetter, csvSafe, formatDateTime, formatMoney, toCsv, toPdf, toXlsx, type Report } from './render.js';

const REPORT: Report = {
  title: 'Demo results',
  subtitle: 'Demo Auction',
  summary: [['Sold', '2']],
  columns: [
    { key: 'name', header: 'Name' },
    { key: 'team', header: 'Team' },
    { key: 'price', header: 'Price (₹)', type: 'money' },
    { key: 'at', header: 'Sold at', type: 'datetime' },
  ],
  rows: [
    { name: 'Demo, "Ace"', team: 'Demo Smashers', price: 14000, at: new Date('2026-12-21T09:13:00Z') },
    { name: '=HYPERLINK("http://x")', team: '-Demo <Kings> & Co', price: -500, at: null },
  ],
  groupBy: 'team',
};

describe('formatting', () => {
  it('uses Indian time and Indian digit grouping', () => {
    expect(formatDateTime(new Date('2026-12-21T09:13:00Z'))).toBe('2026-12-21 14:43');
    expect(formatMoney(100000)).toBe('₹1,00,000');
    expect(formatMoney(-2500, 'Rs ')).toBe('−Rs 2,500');
  });
  it('names spreadsheet columns', () => {
    expect([0, 25, 26, 27, 701].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ']);
  });
});

describe('CSV', () => {
  it('quotes, escapes and defuses formulas', () => {
    expect(csvSafe('=1+1')).toBe("'=1+1");
    expect(csvSafe('@SUM')).toBe("'@SUM");
    expect(csvSafe('Plain')).toBe('Plain');
    const text = toCsv(REPORT).toString('utf8');
    expect(text.startsWith('\uFEFFName,Team,Price (₹),Sold at\r\n')).toBe(true);
    expect(text).toContain('"Demo, ""Ace""",Demo Smashers,14000,2026-12-21 14:43');
    expect(text).toContain(`"'=HYPERLINK(""http://x"")",'-Demo <Kings> & Co,-500,`);
  });
});

describe('XLSX', () => {
  it('writes a valid workbook with escaped text, numbers and a frozen, filtered header', () => {
    const files = unzipSync(new Uint8Array(toXlsx(REPORT)));
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<t xml:space="preserve">-Demo &lt;Kings&gt; &amp; Co</t>');
    expect(sheet).toContain('<v>14000</v>');
    expect(sheet).toContain('<v>-500</v>');
    // Title, subtitle, generated, 1 summary row, blank row → header on row 6.
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A6:D8"/>');
  });
});

describe('PDF', () => {
  it('produces a PDF document', async () => {
    const pdf = await toPdf({ ...REPORT, rows: Array.from({ length: 120 }, (_, i) => ({ name: `Demo ${i}`, team: `Team ${i % 3}`, price: i * 100, at: new Date() })) });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(2000);
  });
});
