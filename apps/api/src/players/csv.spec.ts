import { parseCsv } from './csv.js';

describe('parseCsv', () => {
  it('parses quoted fields, escaped quotes, CRLF and skips blank lines', () => {
    const csv = '\uFEFFname,city\r\n"Demo, Player","He said ""hi"""\r\n\r\nPlain,Pune\n';
    expect(parseCsv(csv)).toEqual([
      ['name', 'city'],
      ['Demo, Player', 'He said "hi"'],
      ['Plain', 'Pune'],
    ]);
  });
});
