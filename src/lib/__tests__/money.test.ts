import { formatCents, parseCents } from '../money';

describe('parseCents', () => {
  it('parses valid amounts to cents', () => {
    expect(parseCents('12.5')).toEqual({ ok: true, cents: 1250 });
    expect(parseCents('12.50')).toEqual({ ok: true, cents: 1250 });
    expect(parseCents('1,000')).toEqual({ ok: true, cents: 100000 });
    expect(parseCents(' 7 ')).toEqual({ ok: true, cents: 700 });
  });
  it.each(['', '0', '0.00', '12.345', 'abc', '-5'])('rejects %p', (bad) => {
    const r = parseCents(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
  });
});

describe('formatCents', () => {
  it('formats dollars with separators and sign', () => {
    expect(formatCents(124000)).toBe('$1,240.00');
    expect(formatCents(-2000)).toBe('-$20.00');
    expect(formatCents(5)).toBe('$0.05');
  });
});

describe('parseBudgetCents', () => {
  it('treats blank and zero as $0 and otherwise parses like parseCents', () => {
    const { parseBudgetCents } = require('../money');
    expect(parseBudgetCents('')).toEqual({ ok: true, cents: 0 });
    expect(parseBudgetCents('0')).toEqual({ ok: true, cents: 0 });
    expect(parseBudgetCents('0.00')).toEqual({ ok: true, cents: 0 });
    expect(parseBudgetCents('3,000')).toEqual({ ok: true, cents: 300000 });
    expect(parseBudgetCents('-1').ok).toBe(false);
  });
});
