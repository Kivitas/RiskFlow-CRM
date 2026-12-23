import { describe, expect, it } from 'vitest';
import {
  getDaysSince,
  isDateOverdue,
  isWithinDateRange,
  safeFormatDate,
  safeParseDate,
} from './dateUtils.js';

describe('safeParseDate', () => {
  it('parses YYYY-MM-DD strings in local time without UTC shift', () => {
    const parsed = safeParseDate('2026-05-15');
    expect(parsed).toBeInstanceOf(Date);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(4);
    expect(parsed.getDate()).toBe(15);
    expect(parsed.getHours()).toBe(0);
    expect(parsed.getMinutes()).toBe(0);
  });

  it('parses whitespace-padded YYYY-MM-DD strings', () => {
    const parsed = safeParseDate('  2026-01-02  ');
    expect(parsed).toBeInstanceOf(Date);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(0);
    expect(parsed.getDate()).toBe(2);
  });

  it('rejects impossible calendar dates like 2026-02-30', () => {
    expect(safeParseDate('2026-02-30')).toBeNull();
    expect(safeParseDate('2026-13-01')).toBeNull();
    expect(safeParseDate('2026-00-10')).toBeNull();
  });

  it('parses full ISO datetime strings', () => {
    const parsed = safeParseDate('2026-06-20T14:30:00.000Z');
    expect(parsed).toBeInstanceOf(Date);
    expect(parsed.toISOString()).toBe('2026-06-20T14:30:00.000Z');
  });

  it('parses valid Date instances as a copy and rejects Invalid Date', () => {
    const original = new Date(2026, 3, 10, 9, 15);
    const parsed = safeParseDate(original);
    expect(parsed).toEqual(original);
    expect(parsed).not.toBe(original);
    expect(safeParseDate(new Date('not-a-date'))).toBeNull();
  });

  it('parses finite numeric timestamps and rejects NaN/Infinity', () => {
    const ts = new Date(2026, 0, 1).getTime();
    expect(safeParseDate(ts)?.getTime()).toBe(ts);
    expect(safeParseDate(0)?.getTime()).toBe(0);
    expect(safeParseDate(NaN)).toBeNull();
    expect(safeParseDate(Infinity)).toBeNull();
    expect(safeParseDate(-Infinity)).toBeNull();
  });

  it('returns null for empty, nullish, boolean, object, and invalid string values', () => {
    expect(safeParseDate(null)).toBeNull();
    expect(safeParseDate(undefined)).toBeNull();
    expect(safeParseDate('')).toBeNull();
    expect(safeParseDate('   ')).toBeNull();
    expect(safeParseDate('not-a-date')).toBeNull();
    expect(safeParseDate(true)).toBeNull();
    expect(safeParseDate(false)).toBeNull();
    expect(safeParseDate({})).toBeNull();
  });
});

describe('safeFormatDate', () => {
  it('formats valid dates with default and custom patterns', () => {
    expect(safeFormatDate('2026-05-15')).toBe('May 15, 2026');
    expect(safeFormatDate('2026-05-15', 'yyyy/MM/dd')).toBe('2026/05/15');
    expect(safeFormatDate(new Date(2026, 11, 25), 'MMM d')).toBe('Dec 25');
  });

  it('returns fallback for invalid values', () => {
    expect(safeFormatDate(null)).toBe('-');
    expect(safeFormatDate('garbage')).toBe('-');
    expect(safeFormatDate(undefined, 'MMM d, yyyy', 'N/A')).toBe('N/A');
  });
});

describe('isWithinDateRange', () => {
  const start = new Date(2026, 0, 1);
  const end = new Date(2026, 0, 31);

  it('returns true for dates inside or on the inclusive boundaries', () => {
    expect(isWithinDateRange('2026-01-01', start, end)).toBe(true);
    expect(isWithinDateRange('2026-01-15', start, end)).toBe(true);
    expect(isWithinDateRange('2026-01-31', start, end)).toBe(true);
  });

  it('returns false for dates strictly outside the range', () => {
    expect(isWithinDateRange('2025-12-31', start, end)).toBe(false);
    expect(isWithinDateRange('2026-02-01', start, end)).toBe(false);
  });

  it('returns false for invalid or missing date values', () => {
    expect(isWithinDateRange(null, start, end)).toBe(false);
    expect(isWithinDateRange(undefined, start, end)).toBe(false);
    expect(isWithinDateRange('invalid', start, end)).toBe(false);
    expect(isWithinDateRange(new Date('bad'), start, end)).toBe(false);
  });

  it('supports string bounds and returns false for invalid non-empty bounds', () => {
    expect(isWithinDateRange('2026-01-15', '2026-01-01', '2026-01-31')).toBe(true);
    expect(isWithinDateRange('2026-01-15', 'invalid', '2026-01-31')).toBe(false);
    expect(isWithinDateRange('2026-01-15', '2026-01-01', 'invalid')).toBe(false);
  });
});

describe('getDaysSince', () => {
  const ref = new Date(2026, 5, 15, 14, 30);

  it('returns positive days for past dates, 0 for same day, and negative for future dates', () => {
    expect(getDaysSince('2026-06-10', ref)).toBe(5);
    expect(getDaysSince('2026-06-15', ref)).toBe(0);
    expect(getDaysSince('2026-06-18', ref)).toBe(-3);
  });

  it('returns integer calendar days across midnight regardless of time of day', () => {
    const lateYesterday = new Date(2026, 5, 14, 23, 59, 59);
    const earlyToday = new Date(2026, 5, 15, 0, 0, 1);
    expect(getDaysSince(lateYesterday, earlyToday)).toBe(1);
  });

  it('returns null when either value or reference is invalid', () => {
    expect(getDaysSince('invalid', ref)).toBeNull();
    expect(getDaysSince('2026-06-10', 'invalid')).toBeNull();
    expect(getDaysSince(null, ref)).toBeNull();
  });
});

describe('isDateOverdue', () => {
  const ref = new Date(2026, 5, 15, 18, 0);

  it('returns true only for dates strictly before start of reference day', () => {
    expect(isDateOverdue('2026-06-14', ref)).toBe(true);
    expect(isDateOverdue(new Date(2026, 5, 14, 23, 59, 59), ref)).toBe(true);
  });

  it('returns false for today (even earlier in the day) and future dates', () => {
    expect(isDateOverdue('2026-06-15', ref)).toBe(false);
    expect(isDateOverdue(new Date(2026, 5, 15, 0, 0, 0), ref)).toBe(false);
    expect(isDateOverdue(new Date(2026, 5, 15, 8, 0, 0), ref)).toBe(false);
    expect(isDateOverdue('2026-06-16', ref)).toBe(false);
  });

  it('returns false for invalid or nullish dates', () => {
    expect(isDateOverdue(null, ref)).toBe(false);
    expect(isDateOverdue('invalid', ref)).toBe(false);
    expect(isDateOverdue('2026-06-14', 'invalid')).toBe(false);
  });
});
