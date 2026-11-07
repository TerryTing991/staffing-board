import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Board, Item, Member } from './board';
import { toDay, weeks } from './dates';
import { boardSpan, busiestDays, canTake, candidatesFor, closingStatus, dailyLoad, extendProject, formatLoad, heatClass, isOffWeek, itemNamesInRange, itemsRunningIn, itemRange, itemsToReassign, markLeft, needsAssignment, revertItems } from './load';

const D = toDay;
const board = (items: Partial<Item>[], extra: Partial<Board> = {}): Board => ({
  members: [{ id: 'a', name: 'Ann', order: 1 }, { id: 'b', name: 'Bo', order: 2 }, { id: 'c', name: 'Cy', order: 3 }],
  projects: [{ id: 'p', name: 'P', start: '2027-01-01', end: '2027-12-31' }],
  items: items.map((x, i) => ({ id: `i${i}`, projectId: 'p', title: `Item ${i}`, ...x })),
  ...extra,
});

describe('dailyLoad', () => {
  it('adds overlapping items and includes both end dates', () => {
    const b = board([
      { memberId: 'a', start: '2027-01-02', end: '2027-01-03' },
      { memberId: 'a', start: '2027-01-03', end: '2027-01-04' },
    ]);
    expect([...dailyLoad(b, 'a', D('2027-01-01'), D('2027-01-05'))]).toEqual([0, 1, 2, 1, 0]);
  });

  it('counts every item as 1, even if an older backup says otherwise', () => {
    const older = { pct: 50 } as Partial<Item>;
    const b = board([{ memberId: 'a', start: '2027-01-01', end: '2027-01-01', ...older }]);
    expect(dailyLoad(b, 'a', D('2027-01-01'), D('2027-01-01'))[0]).toBe(1);
  });

  it('uses project dates when an item has none', () => {
    const b = board([{ memberId: 'a', start: null, end: null }]);
    expect(itemRange(b, b.items[0]!)).toEqual({ s: D('2027-01-01'), e: D('2027-12-31') });
    expect(dailyLoad(b, 'a', D('2027-06-01'), D('2027-06-01'))[0]).toBe(1);
  });

  it('stops counting a project as soon as it is closed', () => {
    const b = board([{ memberId: 'a', start: '2027-01-01', end: '2027-01-31' }]);
    expect(dailyLoad(b, 'a', D('2027-01-10'), D('2027-01-10'))[0]).toBe(1);
    b.projects[0]!.closedAt = '2027-01-05';
    expect(dailyLoad(b, 'a', D('2027-01-10'), D('2027-01-10'))[0]).toBe(0);
  });
});

describe('busiestDays', () => {
  it('reports the busiest day, not the sum, for each column', () => {
    const b = board([
      { memberId: 'a', start: '2027-01-04', end: '2027-01-05' },
      { memberId: 'a', start: '2027-01-07', end: '2027-01-08' },
      { memberId: 'a', start: '2027-01-11', end: '2027-01-12' },
      { memberId: 'a', start: '2027-01-12', end: '2027-01-13' },
    ]);
    const from = D('2027-01-04');
    const to = D('2027-01-24');
    // Two items that never overlap in the first week show as 1.
    expect(busiestDays(dailyLoad(b, 'a', from, to), from, weeks(from, to))).toEqual([1, 2, 0]);
  });
});

describe('candidatesFor', () => {
  const b = board([
    { start: '2027-02-01', end: '2027-02-28' },
    { memberId: 'a', start: '2027-02-01', end: '2027-02-28' },
    { memberId: 'b', start: '2027-02-01', end: '2027-02-05' },
  ]);
  const target = b.items[0]!;
  const list = candidatesFor(b, target, itemRange(b, target)!);

  it('lists everyone in team order, whatever their load', () => {
    expect(list.map((x) => x.member.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the current owner in place', () => {
    const owned = board([
      { start: '2027-02-01', end: '2027-02-28', memberId: 'b' },
      { memberId: 'a', start: '2027-02-01', end: '2027-02-05' },
    ]);
    const item = owned.items[0]!;
    const result = candidatesFor(owned, item, itemRange(owned, item)!);
    expect(result.map((x) => x.member.id)).toEqual(['a', 'b', 'c']);
  });

  it('counts other items in the same project', () => {
    expect(list.find((x) => x.member.id === 'a')!.inProject).toBe(1);
  });
});

describe('itemNamesInRange', () => {
  const b = board([
    { title: 'Later', memberId: 'a', start: '2027-01-08', end: '2027-01-20' },
    { title: 'Earlier', memberId: 'a', start: '2027-01-01', end: '2027-01-05' },
    { title: 'Other person', memberId: 'b', start: '2027-01-01', end: '2027-01-20' },
  ]);

  it('lists the items touching a period, earliest first', () => {
    expect(itemNamesInRange(b, 'a', D('2027-01-04'), D('2027-01-10'))).toEqual(['P: Earlier', 'P: Later']);
  });

  it('includes both end dates and nothing outside them', () => {
    expect(itemNamesInRange(b, 'a', D('2027-01-05'), D('2027-01-07'))).toEqual(['P: Earlier']);
    expect(itemNamesInRange(b, 'a', D('2027-01-06'), D('2027-01-07'))).toEqual([]);
  });

  it('leaves out closed projects', () => {
    const closed = structuredClone(b);
    closed.projects[0]!.closedAt = '2027-01-02';
    expect(itemNamesInRange(closed, 'a', D('2027-01-01'), D('2027-01-31'))).toEqual([]);
  });
});

describe('boardSpan', () => {
  it('runs from the earliest open project to the latest', () => {
    const b = board([]);
    b.projects.push({ id: 'q', name: 'Q', start: '2026-06-01', end: '2026-07-01' });
    expect(boardSpan(b)).toEqual({ s: D('2026-06-01'), e: D('2027-12-31') });
  });

  it('includes items that run outside their project', () => {
    const b = board([{ start: '2026-12-01', end: '2028-02-01' }]);
    expect(boardSpan(b)).toEqual({ s: D('2026-12-01'), e: D('2028-02-01') });
  });

  it('ignores closed projects and their items', () => {
    const b = board([{ start: '2026-12-01', end: '2028-02-01' }]);
    b.projects[0]!.closedAt = '2027-01-01';
    expect(boardSpan(b)).toBeNull();
    b.projects.push({ id: 'q', name: 'Q', start: '2027-03-01', end: '2027-04-01' });
    expect(boardSpan(b)).toEqual({ s: D('2027-03-01'), e: D('2027-04-01') });
  });

  it('is empty with no projects', () => {
    expect(boardSpan({ members: [], projects: [], items: [] })).toBeNull();
  });
});

describe('someone leaving', () => {
  const ids = (): (() => string) => { let n = 0; return () => `new${++n}`; };
  const base = (): Board => board([
    { id: 'done', no: 1, title: 'Done', memberId: 'a', start: '2027-01-01', end: '2027-01-31' },
    { id: 'running', no: 2, title: 'Running', memberId: 'a', start: '2027-02-01', end: '2027-03-31' },
    { id: 'later', no: 3, title: 'Later', memberId: 'a', start: '2027-05-01', end: '2027-05-31' },
    { id: 'other', no: 4, title: 'Other', memberId: 'b', start: '2027-02-01', end: '2027-03-31' },
  ]);

  it('counts the items that run past the last day', () => {
    expect(itemsToReassign(base(), 'a', '2027-02-15').map((i) => i.id)).toEqual(['running', 'later']);
  });

  it('splits work under way at the last day, and leaves earlier work alone', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    const by = (id: string): Item => after.items.find((i) => i.id === id)!;
    expect(by('done')).toMatchObject({ memberId: 'a', end: '2027-01-31' });
    expect(by('running')).toMatchObject({ memberId: 'a', start: '2027-02-01', end: '2027-02-15' });
    expect(by('new1')).toMatchObject({ memberId: null, title: 'Running (continued)', start: '2027-02-16', end: '2027-03-31', projectId: 'p' });
    expect(after.members.find((m) => m.id === 'a')?.leftOn).toBe('2027-02-15');
  });

  it('unassigns work that had not started', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    expect(after.items.find((i) => i.id === 'later')).toMatchObject({ memberId: null, start: '2027-05-01' });
  });

  it('does not touch anyone else, or change the board it was given', () => {
    const before = base();
    const snapshot = structuredClone(before);
    const after = markLeft(before, 'a', '2027-02-15', ids());
    expect(before).toEqual(snapshot);
    expect(after.items.find((i) => i.id === 'other')).toEqual(snapshot.items.find((i) => i.id === 'other'));
  });

  it('keeps closed projects as history', () => {
    const b = base();
    b.projects[0]!.closedAt = '2027-01-01';
    const after = markLeft(b, 'a', '2027-02-15', ids());
    expect(after.items).toEqual(b.items);
    expect(after.members.find((m) => m.id === 'a')?.leftOn).toBe('2027-02-15');
  });

  it('keeps the same load up to the last day, and none after it', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    expect(dailyLoad(after, 'a', D('2027-02-15'), D('2027-02-15'))[0]).toBe(1);
    expect(dailyLoad(after, 'a', D('2027-02-16'), D('2027-02-16'))[0]).toBe(0);
    expect(dailyLoad(after, 'a', D('2027-05-10'), D('2027-05-10'))[0]).toBe(0);
  });

  it('flags the new pieces as needing someone, and no others', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    expect(after.items.filter((i) => needsAssignment(after, i)).map((i) => i.id).sort()).toEqual(['later', 'new1']);
  });

  it('does not stack the word continued when work changes hands twice', () => {
    const once = markLeft(base(), 'a', '2027-02-15', ids());
    const piece = once.items.find((i) => i.id === 'new1')!;
    piece.memberId = 'b';
    const twice = markLeft(once, 'b', '2027-03-01', () => 'new2');
    expect(twice.items.find((i) => i.id === 'new2')?.title).toBe('Running (continued)');
  });

  it('flags an item extended past its owner\'s last day', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    after.items.find((i) => i.id === 'running')!.end = '2027-02-20';
    expect(needsAssignment(after, after.items.find((i) => i.id === 'running')!)).toBe(true);
  });

  it('offers a leaver only work that ends before they go', () => {
    const m = { id: 'x', name: 'X', leftOn: '2027-02-15' };
    expect(canTake(m, { s: D('2027-02-01'), e: D('2027-02-15') })).toBe(true);
    expect(canTake(m, { s: D('2027-02-01'), e: D('2027-02-16') })).toBe(false);
  });

  it('takes leavers out of the candidates, but keeps a current owner visible', () => {
    const after = markLeft(base(), 'a', '2027-02-15', ids());
    const piece = after.items.find((i) => i.id === 'new1')!;
    expect(candidatesFor(after, piece, itemRange(after, piece)!).map((x) => x.member.id)).toEqual(['b', 'c']);
    const extended = after.items.find((i) => i.id === 'running')!;
    extended.end = '2027-03-31';
    expect(candidatesFor(after, extended, itemRange(after, extended)!).map((x) => x.member.id)).toContain('a');
  });
});

describe('display helpers', () => {
  it('rounds load to one decimal', () => {
    expect(formatLoad(1.25)).toBe('1.3');
    expect(formatLoad(2)).toBe('2');
  });

  it('maps load to a color band', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 8].map(heatClass)).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'h4', 'h5', 'h5']);
  });
});

describe('extendProject', () => {
  const ids = (): (() => string) => { let n = 0; return () => `new${++n}`; };
  const base = (leftOn?: string): Board => ({
    members: [{ id: 'a', name: 'Ann', leftOn }, { id: 'b', name: 'Bo' }],
    projects: [
      { id: 'p', name: 'P', start: '2027-01-01', end: '2027-03-31' },
      { id: 'q', name: 'Q', start: '2027-01-01', end: '2027-03-31' },
    ],
    items: [
      { id: 'last', projectId: 'p', no: 1, title: 'Last', start: '2027-02-01', end: '2027-03-31', memberId: 'a' },
      { id: 'early', projectId: 'p', no: 2, title: 'Early', start: '2027-01-01', end: '2027-02-28', memberId: 'a' },
      { id: 'blank', projectId: 'p', no: 3, title: 'Blank', start: null, end: null, memberId: 'b' },
      { id: 'other', projectId: 'q', no: 1, title: 'Other', start: '2027-02-01', end: '2027-03-31', memberId: 'a' },
    ],
  });
  const endOf = (b: Board, id: string): string | null | undefined => b.items.find((i) => i.id === id)?.end;

  it('moves the project and only its items that ended on the old date', () => {
    const after = extendProject(base(), 'p', '2027-05-31', ids());
    expect(after.projects.find((p) => p.id === 'p')?.end).toBe('2027-05-31');
    expect(after.projects.find((p) => p.id === 'q')?.end).toBe('2027-03-31');
    expect(endOf(after, 'last')).toBe('2027-05-31');
    expect(endOf(after, 'early')).toBe('2027-02-28');
    expect(endOf(after, 'other')).toBe('2027-03-31');
    expect(after.items).toHaveLength(4);
  });

  it('lets items without their own dates follow the project, as they already do', () => {
    const after = extendProject(base(), 'p', '2027-05-31', ids());
    expect(endOf(after, 'blank')).toBeNull();
    const r = itemRange(after, after.items.find((i) => i.id === 'blank')!);
    expect(r?.e).toBe(D('2027-05-31'));
  });

  it('counts the moved weeks toward the owner\'s load', () => {
    const after = extendProject(base(), 'p', '2027-05-31', ids());
    const load = dailyLoad(after, 'a', D('2027-04-15'), D('2027-04-15'));
    expect(load[0]).toBe(1);
  });

  it('keeps an owner who stays through the new end date', () => {
    const after = extendProject(base('2027-06-30'), 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'last')?.memberId).toBe('a');
    expect(after.items).toHaveLength(4);
  });

  it('splits at the last day when the owner leaves before the new end date', () => {
    const after = extendProject(base('2027-04-15'), 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'last')).toMatchObject({ end: '2027-04-15', memberId: 'a' });
    expect(after.items.find((i) => i.id === 'new1')).toMatchObject({ projectId: 'p', title: 'Last (continued)', start: '2027-04-16', end: '2027-05-31', memberId: null });
    expect(after.items.filter((i) => needsAssignment(after, i)).map((i) => i.id)).toEqual(['new1']);
  });

  it('does not touch the owner\'s work in other projects when splitting', () => {
    const b = base('2027-03-15');
    const after = extendProject(b, 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'other')).toEqual(b.items.find((i) => i.id === 'other'));
  });

  it('unassigns an item the leaver never started', () => {
    const b = base('2027-01-15');
    const after = extendProject(b, 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'last')).toMatchObject({ start: '2027-02-01', end: '2027-05-31', memberId: null });
  });

  it('splits an item with no end of its own when the owner leaves before the new end date', () => {
    const b = base('2027-04-15');
    b.items = [{ id: 'follows', projectId: 'p', no: 1, title: 'Follows', start: '2027-02-01', end: null, memberId: 'a' }];
    const after = extendProject(b, 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'follows')).toMatchObject({ end: '2027-04-15', memberId: 'a' });
    expect(after.items.find((i) => i.id === 'new1')).toMatchObject({ start: '2027-04-16', end: '2027-05-31', memberId: null });
    expect(after.items.filter((i) => needsAssignment(after, i)).map((i) => i.id)).toEqual(['new1']);
  });

  it('splits an item with no start of its own, using the project start', () => {
    const b = base('2027-04-15');
    b.items[0]!.start = null;
    const after = extendProject(b, 'p', '2027-05-31', ids());
    expect(after.items.find((i) => i.id === 'last')).toMatchObject({ start: '2027-01-01', end: '2027-04-15', memberId: 'a' });
  });

  it('does not change the board it was given', () => {
    const b = base('2027-04-15');
    const copy = structuredClone(b);
    extendProject(b, 'p', '2027-05-31', ids());
    expect(b).toEqual(copy);
  });
});

describe('revertItems', () => {
  const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, projectId: 'p', title: id, start: '2027-01-01', end: '2027-01-31', memberId: 'a', ...extra });
  const before = [item('moved'), item('split'), item('same')];
  const after = [
    item('moved', { end: '2027-03-31' }),
    item('split', { end: '2027-01-15' }),
    item('same'),
    item('rest', { start: '2027-01-16', memberId: null }),
  ];

  it('removes what the action created and restores what it changed', () => {
    expect(revertItems(after, before, after)).toEqual(before);
  });

  it('keeps an item added afterwards', () => {
    const added = item('added');
    expect(revertItems([...after, added], before, after).map((i) => i.id)).toEqual(['moved', 'split', 'same', 'added']);
  });

  it('keeps a new name given afterwards', () => {
    const renamed = after.map((i) => (i.id === 'moved' ? { ...i, title: 'New name' } : i));
    expect(revertItems(renamed, before, after).find((i) => i.id === 'moved')).toMatchObject({ title: 'New name', end: '2027-01-31' });
  });

  it('keeps later changes to items the action did not touch', () => {
    const edited = after.map((i) => (i.id === 'same' ? { ...i, end: '2027-09-01', memberId: 'b' } : i));
    expect(revertItems(edited, before, after).find((i) => i.id === 'same')).toMatchObject({ end: '2027-09-01', memberId: 'b' });
  });

  it('does not bring back an item deleted afterwards', () => {
    const fewer = after.filter((i) => i.id !== 'moved');
    expect(revertItems(fewer, before, after).map((i) => i.id)).toEqual(['split', 'same']);
  });
});

describe('closingStatus', () => {
  const today = D('2026-11-15');

  it('reads the calendar month, not the next 30 days', () => {
    expect(closingStatus('2026-11-15', today)).toBe('this-month');
    expect(closingStatus('2026-11-30', today)).toBe('this-month');
    expect(closingStatus('2026-12-01', today)).toBe('next-month');
    expect(closingStatus('2026-12-31', today)).toBe('next-month');
    expect(closingStatus('2027-01-01', today)).toBeNull();
    expect(closingStatus('2027-11-15', today)).toBeNull();
  });

  it('crosses the end of the year', () => {
    const december = D('2026-12-20');
    expect(closingStatus('2026-12-31', december)).toBe('this-month');
    expect(closingStatus('2027-01-31', december)).toBe('next-month');
    expect(closingStatus('2027-02-01', december)).toBeNull();
  });

  it('handles month ends of different lengths', () => {
    expect(closingStatus('2027-02-28', D('2027-01-31'))).toBe('next-month');
    expect(closingStatus('2027-03-01', D('2027-01-31'))).toBeNull();
  });

  it('flags a project still open after its end date', () => {
    expect(closingStatus('2026-11-14', today)).toBe('past-end');
    expect(closingStatus('2026-01-01', today)).toBe('past-end');
  });
});

describe('itemsRunningIn', () => {
  const titles = (b: Board, from: string, to: string): string[] =>
    itemsRunningIn(b, D(from), D(to)).flatMap((g) => g.items.map((i) => i.title));
  const monday = '2027-03-01';
  const sunday = '2027-03-07';

  it('counts items touching either end of the week, and nothing outside it', () => {
    const b = board([
      { title: 'ended Sunday before', start: '2027-02-01', end: '2027-02-28' },
      { title: 'ends Monday', start: '2027-02-01', end: monday },
      { title: 'inside', start: '2027-03-03', end: '2027-03-04' },
      { title: 'spans it', start: '2027-02-01', end: '2027-04-01' },
      { title: 'starts Sunday', start: sunday, end: '2027-04-01' },
      { title: 'starts next Monday', start: '2027-03-08', end: '2027-04-01' },
    ]);
    expect(titles(b, monday, sunday)).toEqual(['ends Monday', 'inside', 'spans it', 'starts Sunday']);
  });

  it('uses the project dates for items without their own', () => {
    expect(titles(board([{ title: 'no dates' }]), monday, sunday)).toEqual(['no dates']);
  });

  it('leaves out closed projects and keeps unassigned items', () => {
    const b: Board = {
      members: [],
      projects: [
        { id: 'late', name: 'Late', start: '2027-02-01', end: '2027-12-31' },
        { id: 'early', name: 'Early', start: '2027-01-01', end: '2027-12-31' },
        { id: 'done', name: 'Done', start: '2027-01-01', end: '2027-12-31', closedAt: '2027-02-01' },
      ],
      items: [
        { id: '1', projectId: 'late', title: 'L', memberId: null },
        { id: '2', projectId: 'done', title: 'D', memberId: null },
        { id: '4', projectId: 'early', no: 2, title: 'E2', memberId: null },
        { id: '3', projectId: 'early', no: 1, title: 'E1', memberId: null },
      ],
    };
    const groups = itemsRunningIn(b, D(monday), D(sunday));
    expect(groups.map((g) => g.project.name)).toEqual(['Early', 'Late']);
    expect(groups[0]?.items.map((i) => i.title)).toEqual(['E1', 'E2']);
  });
});

describe('joining dates', () => {
  const week = { s: D('2027-02-01'), e: D('2027-02-07') };
  const joining = { id: 'x', name: 'X', joinedOn: '2027-02-03' };

  it('offers only work that starts on or after the first day', () => {
    expect(canTake(joining, { s: D('2027-02-03'), e: D('2027-03-01') })).toBe(true);
    expect(canTake(joining, { s: D('2027-02-02'), e: D('2027-03-01') })).toBe(false);
    expect(canTake({ id: 'y', name: 'Y' }, { s: D('2027-02-02'), e: D('2027-03-01') })).toBe(true);
  });

  it('still checks the last day for someone with both dates', () => {
    const both = { ...joining, leftOn: '2027-03-01' };
    expect(canTake(both, { s: D('2027-02-03'), e: D('2027-03-01') })).toBe(true);
    expect(canTake(both, { s: D('2027-02-03'), e: D('2027-03-02') })).toBe(false);
  });

  it('marks weeks before joining as off, but counts the week they join in', () => {
    expect(isOffWeek(joining, { s: D('2027-01-25'), e: D('2027-01-31') }, 0)).toBe(true);
    expect(isOffWeek(joining, week, 0)).toBe(false);
    expect(isOffWeek({ id: 'y', name: 'Y' }, week, 0)).toBe(false);
  });

  it('never hides work assigned before the joining date', () => {
    expect(isOffWeek(joining, { s: D('2027-01-25'), e: D('2027-01-31') }, 2)).toBe(false);
  });

  it('marks weeks after the last day as off', () => {
    const leaver = { id: 'z', name: 'Z', leftOn: '2027-01-31' };
    expect(isOffWeek(leaver, week, 0)).toBe(true);
    expect(isOffWeek(leaver, { s: D('2027-01-25'), e: D('2027-01-31') }, 0)).toBe(false);
  });
});

describe('the bundled example', () => {
  const example: Board = JSON.parse(readFileSync('public/example-40.json', 'utf8'));
  const loadOn = (memberId: string, day: number): number => {
    let total = 0;
    for (const i of example.items) {
      if (i.memberId === memberId && D(i.start!) <= day && day <= D(i.end!)) total += 1;
    }
    return total;
  };

  it('has 40 projects with 6 to 10 different people each', () => {
    expect(example.projects).toHaveLength(40);
    for (const p of example.projects) {
      const people = new Set(example.items.filter((i) => i.projectId === p.id && i.memberId).map((i) => i.memberId));
      expect(people.size).toBeGreaterThanOrEqual(6);
      expect(people.size).toBeLessThanOrEqual(10);
    }
  });

  it('has three people leaving and two joining, with the work split the way the app splits it', () => {
    const named = (name: string): Member => example.members.find((m) => m.name === name)!;
    expect(example.members.filter((m) => m.leftOn).map((m) => m.name)).toEqual(['Gia', 'Owen', 'Uma']);
    expect(example.members.filter((m) => !m.leftOn)).toHaveLength(29);
    expect(named('Elio').joinedOn).toBe('2026-10-05');
    expect(named('Faye').joinedOn).toBe('2027-01-04');
    const firstDay = (m: Member): string => example.items.filter((i) => i.memberId === m.id).map((i) => i.start!).sort()[0]!;
    expect(firstDay(named('Elio'))).toBe('2026-10-05');
    expect(firstDay(named('Faye'))).toBe('2027-01-04');
    for (const m of example.members.filter((x) => x.leftOn)) {
      for (const i of example.items.filter((x) => x.memberId === m.id)) expect(i.end! <= m.leftOn!).toBe(true);
    }
    const open = example.items.filter((i) => !i.memberId);
    expect(open.length).toBeGreaterThan(0);
    expect(example.items.filter((i) => needsAssignment(example, i))).toEqual(open);
    for (const rest of example.items.filter((i) => i.title.endsWith('(continued)'))) {
      const earlier = example.items.find((i) => i.id === rest.id.slice(0, -1))!;
      expect(D(earlier.end!) + 1).toBe(D(rest.start!));
      const leaver = example.members.find((m) => m.id === earlier.memberId)!;
      expect(earlier.end).toBe(leaver.leftOn);
    }
    expect(open.every((i) => i.start! > named('Gia').leftOn!)).toBe(true);
    expect(example.items.filter((i) => i.title.endsWith('(continued)') && i.memberId).length).toBeGreaterThan(0);
  });

  it('gives everyone else a joining date on a weekday in the three years before the first project', () => {
    const earlier = example.members.filter((m) => !['Elio', 'Faye'].includes(m.name));
    expect(earlier).toHaveLength(30);
    for (const m of earlier) {
      expect(m.joinedOn! >= '2023-08-03' && m.joinedOn! < '2026-08-03').toBe(true);
      expect([0, 6]).not.toContain(new Date(`${m.joinedOn}T00:00:00Z`).getUTCDay());
    }
    expect(new Set(earlier.map((m) => m.joinedOn)).size).toBeGreaterThan(25);
  });

  it('keeps everyone busy every week they are on the team, with real differences between people', () => {
    const from = Math.min(...example.projects.map((p) => D(p.start)));
    const to = Math.max(...example.projects.map((p) => D(p.end)));
    const columns = weeks(from, to);
    const weeklyFrom = columns[0]!.s;
    const weeklyTo = columns[columns.length - 1]!.e;
    const peaks: number[] = [];
    for (const m of example.members) {
      const cells = busiestDays(dailyLoad(example, m.id, weeklyFrom, weeklyTo), weeklyFrom, columns);
      const firstDay = D(m.joinedOn!);
      const lastDay = m.leftOn ? D(m.leftOn) : to;
      const onTeam = cells.filter((_, i) => columns[i]!.e >= firstDay && columns[i]!.s <= lastDay);
      expect(Math.min(...onTeam)).toBeGreaterThanOrEqual(1);
      peaks.push(Math.max(...cells));
    }
    expect(Math.min(...peaks)).toBeLessThanOrEqual(2);
    expect(Math.max(...peaks)).toBeGreaterThanOrEqual(4);
    expect(new Set(peaks).size).toBeGreaterThanOrEqual(3);
  });

  it('includes both overlapping and separate projects', () => {
    const pairs = example.projects.flatMap((a, i) => example.projects.slice(i + 1).map((b) => a.start <= b.end && b.start <= a.end));
    expect(pairs.some(Boolean)).toBe(true);
    expect(pairs.some((x) => !x)).toBe(true);
  });

  it('matches a separate day-by-day calculation for every item and person', () => {
    let checked = 0;
    for (const it of example.items) {
      const r = itemRange(example, it)!;
      for (const m of example.members) {
        const fast = dailyLoad(example, m.id, r.s, r.e);
        for (let d = r.s; d <= r.e; d += 11) expect(fast[d - r.s]).toBe(loadOn(m.id, d));
        checked++;
      }
    }
    expect(checked).toBe(example.items.length * example.members.length);
  });
});
