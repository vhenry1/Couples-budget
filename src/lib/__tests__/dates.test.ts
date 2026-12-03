import { addMonths, monthLabel, monthStart, toLocalDate } from '../dates';

describe('dates', () => {
  it('uses the local calendar date, not UTC', () => {
    expect(toLocalDate(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
  });
  it('finds the month start', () => {
    expect(monthStart('2026-12-31')).toBe('2026-12-01');
    expect(monthStart(new Date(2026, 0, 15))).toBe('2026-01-01');
  });
  it('adds months across year boundaries', () => {
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
    expect(addMonths('2026-03-01', -14)).toBe('2025-01-01');
  });
  it('labels a month', () => {
    expect(monthLabel('2026-12-01')).toBe('December 2026');
  });
});
