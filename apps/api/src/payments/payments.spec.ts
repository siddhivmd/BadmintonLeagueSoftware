import { feeStatus, looksLikeCardNumber } from './payments.service.js';

describe('looksLikeCardNumber', () => {
  it('flags 13-19 digit numbers, with or without separators', () => {
    expect(looksLikeCardNumber('4111 1111 1111 1111')).toBe(true);
    expect(looksLikeCardNumber('4111-1111-1111-1111')).toBe(true);
    expect(looksLikeCardNumber('378282246310005')).toBe(true);
  });
  it('allows receipts and UPI ids', () => {
    expect(looksLikeCardNumber('UPI-412345678901')).toBe(false);
    expect(looksLikeCardNumber('412345678901')).toBe(false);
    expect(looksLikeCardNumber('RCPT 0042')).toBe(false);
  });
});

describe('feeStatus', () => {
  it('reports unpaid, partial, paid and overpaid without correcting anything', () => {
    expect(feeStatus(5000, 0)).toBe('UNPAID');
    expect(feeStatus(5000, 2000)).toBe('PARTIAL');
    expect(feeStatus(5000, 5000)).toBe('PAID');
    expect(feeStatus(5000, 6000)).toBe('OVERPAID');
    expect(feeStatus(0, 0)).toBe('PAID');
  });
});
