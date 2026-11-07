import { describe, expect, it } from 'vitest';
import { parseBackup, shiftDates, toBackupText } from './backup';
import type { Board } from './board';

const good: Board = {
  members: [{ id: 'm1', name: 'Ann' }],
  projects: [{ id: 'p1', name: 'P', start: '2027-01-01', end: '2027-02-01' }],
  items: [{ id: 'i1', projectId: 'p1', title: 'Item 1', start: '2027-01-05', end: null, memberId: 'm1' }],
};
const withChange = (change: (b: Board) => void): string => {
  const copy = structuredClone(good);
  change(copy);
  return JSON.stringify(copy);
};

describe('parseBackup', () => {
  it('round-trips a backup', () => {
    expect(parseBackup(toBackupText(good))).toEqual(good);
  });

  it.each([
    ['not json', '{', 'not valid JSON'],
    ['missing lists', '{"members":[]}', 'needs members'],
    ['no name', withChange((b) => { b.members[0]!.name = ''; }), 'missing an id or name'],
    ['unsafe id', withChange((b) => { b.members[0]!.id = '"><img src=x>'; }), 'missing an id or name'],
    ['bad project date', withChange((b) => { b.projects[0]!.start = 'soon'; }), 'invalid id, name or date'],
    ['unknown project', withChange((b) => { b.items[0]!.projectId = 'nope'; }), 'invalid id, project or date'],
    ['unknown person', withChange((b) => { b.items[0]!.memberId = 'nope'; }), 'not on the team list'],
    ['bad last day', withChange((b) => { b.members[0]!.leftOn = 'soon'; }), 'invalid last day'],
    ['bad joining date', withChange((b) => { b.members[0]!.joinedOn = 'soon'; }), 'invalid joining date'],
    ['duplicate item', withChange((b) => { b.items.push(b.items[0]!); }), 'share the same id'],
    ['an impossible item date', withChange((b) => { b.items[0]!.start = '2027-02-30'; }), 'invalid id, project or date'],
    ['an impossible project date', withChange((b) => { b.projects[0]!.end = '2027-02-29'; }), 'invalid id, name or date'],
    ['an impossible last day', withChange((b) => { b.members[0]!.leftOn = '2027-13-01'; }), 'invalid last day'],
    ['an impossible joining date', withChange((b) => { b.members[0]!.joinedOn = '2027-04-31'; }), 'invalid joining date'],
    ['an impossible closing date', withChange((b) => { b.projects[0]!.closedAt = '2027-02-30'; }), 'invalid id, name or date'],
    ['a project ending before it starts', withChange((b) => { b.projects[0]!.end = '2026-12-31'; }), 'P ends before it starts'],
    ['an item ending before it starts', withChange((b) => { b.items[0]!.end = '2027-01-04'; }), 'Item 1 ends before it starts'],
  ])('rejects %s', (_name, text, message) => {
    expect(() => parseBackup(text)).toThrow(message);
  });
});

describe('parseBackup with dates the app can produce', () => {
  it('still takes an item with one blank date that falls outside the project', () => {
    const text = withChange((b) => { b.items[0]!.start = null; b.items[0]!.end = '2026-06-01'; });
    expect(parseBackup(text).items[0]?.end).toBe('2026-06-01');
  });

  it('takes a leap day in a leap year', () => {
    const text = withChange((b) => { b.items[0]!.start = '2028-02-29'; b.items[0]!.end = '2028-03-01'; b.projects[0]!.end = '2028-12-31'; });
    expect(parseBackup(text).items[0]?.start).toBe('2028-02-29');
  });
});

describe('shiftDates', () => {
  it('moves joining dates, last working days and closing dates too', () => {
    const moved = shiftDates({
      members: [{ id: 'm1', name: 'Ann', joinedOn: '2027-01-02', leftOn: '2027-01-10' }, { id: 'm2', name: 'Bo' }],
      projects: [{ id: 'p1', name: 'P', start: '2027-01-01', end: '2027-02-01', closedAt: '2027-02-01' }],
      items: [],
    }, 3);
    expect(moved.members[0]?.joinedOn).toBe('2027-01-05');
    expect(moved.members[0]?.leftOn).toBe('2027-01-13');
    expect(moved.members[1]?.joinedOn).toBeUndefined();
    expect(moved.members[1]?.leftOn).toBeUndefined();
    expect(moved.projects[0]?.closedAt).toBe('2027-02-04');
  });

  it('moves project and item dates and keeps blank ones blank', () => {
    const moved = shiftDates(good, 31);
    expect(moved.projects[0]).toMatchObject({ start: '2027-02-01', end: '2027-03-04' });
    expect(moved.items[0]).toMatchObject({ start: '2027-02-05', end: null });
  });
});
