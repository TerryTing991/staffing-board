import { describe, expect, it } from 'vitest';
import { formatDay, isCompleteDate, normalizeDate, toDay, todayDay, weeks } from './dates';

describe('dates', () => {
  it('round-trips ISO dates, including leap days', () => {
    for (const iso of ['2026-11-06', '2028-02-29', '1999-12-31']) expect(formatDay(toDay(iso))).toBe(iso);
  });

  it('counts whole days across a daylight-saving change', () => {
    expect(toDay('2027-03-15') - toDay('2027-03-13')).toBe(2);
  });

  it('reads today in local time', () => {
    expect(formatDay(todayDay(new Date(2026, 10, 6, 23, 59)))).toBe('2026-11-06');
  });

});

describe('isCompleteDate', () => {
  it('accepts a whole date', () => {
    expect(isCompleteDate('2026-12-28')).toBe(true);
  });

  it.each(['', '0002-12-28', '0202-12-28', '202611-02-01', '2026-02-31', '2026-13-01'])('rejects %s', (value) => {
    expect(isCompleteDate(value)).toBe(false);
  });
});

describe('normalizeDate', () => {
  it.each([
    ['2026-12-28', '2026-12-28'],
    ['2026/12/28', '2026-12-28'],
    ['2026.1.5', '2026-01-05'],
    ['2026-1-5', '2026-01-05'],
    ['20261228', '2026-12-28'],
    [' 2026-12-28 ', '2026-12-28'],
    ['2028-02-29', '2028-02-29'],
  ])('reads %s', (text, iso) => {
    expect(normalizeDate(text)).toBe(iso);
  });

  it.each(['', '2026', '2026-12', '2026-02-30', '2027-02-29', '2026-00-10', 'soon', '12/28/2026'])('rejects %s', (text) => {
    expect(normalizeDate(text)).toBeNull();
  });
});

describe('weeks', () => {
  it('starts on the Monday of the first week and ends on the Sunday of the last', () => {
    // 2026-08-05 is a Wednesday and 2026-08-20 is a Thursday.
    const w = weeks(toDay('2026-08-05'), toDay('2026-08-20'));
    expect(w.map((x) => formatDay(x.s))).toEqual(['2026-08-03', '2026-08-10', '2026-08-17']);
    expect(formatDay(w[2]!.e)).toBe('2026-08-23');
  });

  it('handles periods that begin on a Monday or a Sunday', () => {
    expect(weeks(toDay('2026-08-03'), toDay('2026-08-03')).map((x) => formatDay(x.s))).toEqual(['2026-08-03']);
    expect(weeks(toDay('2026-08-09'), toDay('2026-08-10')).map((x) => formatDay(x.s))).toEqual(['2026-08-03', '2026-08-10']);
  });

  it('labels each week with its Monday, across a new year', () => {
    const w = weeks(toDay('2026-12-28'), toDay('2027-01-05'));
    expect(w.map((x) => [x.label, x.month, x.year])).toEqual([['28', 'Dec', 2026], ['4', 'Jan', 2027]]);
  });

  it('covers every day exactly once', () => {
    const w = weeks(toDay('2026-08-04'), toDay('2028-05-23'));
    w.slice(1).forEach((x, i) => expect(x.s).toBe(w[i]!.e + 1));
    w.forEach((x) => expect(x.e - x.s).toBe(6));
  });
});
