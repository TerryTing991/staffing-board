import { activeProjects, itemsInProject, sortedMembers, type Board, type Item, type Member, type Project } from './board';
import { ISO_DATE, formatDay, fromDay, toDay, type Bucket } from './dates';

export interface DayRange {
  s: number;
  e: number;
}

/** An item's dates, falling back to its project's when blank. Null if there are none. */
export function itemRange(b: Board, it: Item): DayRange | null {
  const p = b.projects.find((x) => x.id === it.projectId);
  const start = it.start || p?.start;
  const end = it.end || p?.end;
  return start && end && ISO_DATE.test(start) && ISO_DATE.test(end)
    ? { s: toDay(start), e: toDay(end) }
    : null;
}

export const isClosedItem = (b: Board, it: Item): boolean =>
  Boolean(b.projects.find((p) => p.id === it.projectId)?.closedAt);

/** Names of a person's open items that touch [from, to], earliest first. */
export function itemNamesInRange(b: Board, memberId: string, from: number, to: number): string[] {
  return activeItemsOf(b, memberId)
    .map((it) => ({ it, r: itemRange(b, it) }))
    .filter((x): x is { it: Item; r: DayRange } => x.r !== null && x.r.s <= to && x.r.e >= from)
    .sort((x, y) => x.r.s - y.r.s)
    .map(({ it }) => `${b.projects.find((p) => p.id === it.projectId)?.name}: ${it.title}`);
}

/** True when an open item has nobody to carry it through to its end. */
export function needsAssignment(b: Board, it: Item): boolean {
  if (!it.memberId) return true;
  const leftOn = b.members.find((m) => m.id === it.memberId)?.leftOn;
  const r = itemRange(b, it);
  return Boolean(leftOn && r && r.e > toDay(leftOn));
}

/** Someone can take an item only if they are here for all of it. */
export const canTake = (m: Member, range: DayRange): boolean =>
  (!m.joinedOn || toDay(m.joinedOn) <= range.s) && (!m.leftOn || toDay(m.leftOn) >= range.e);

/** A week the person is not on the team. Work that was assigned anyway still shows before they join. */
export const isOffWeek = (m: Member, week: DayRange, load: number): boolean =>
  (Boolean(m.leftOn) && week.s > toDay(m.leftOn as string))
  || (load === 0 && Boolean(m.joinedOn) && week.e < toDay(m.joinedOn as string));

/** A person's items in projects that are still open. */
export const activeItemsOf = (b: Board, memberId: string): Item[] =>
  b.items.filter((i) => i.memberId === memberId && !isClosedItem(b, i));

/** How many items a person has on each day of [from, to]. */
export function dailyLoad(b: Board, memberId: string, from: number, to: number): Int32Array {
  const diff = new Int32Array(to - from + 2);
  for (const it of activeItemsOf(b, memberId)) {
    const r = itemRange(b, it);
    if (!r) continue;
    const a = Math.max(r.s, from);
    const e = Math.min(r.e, to);
    if (a > e) continue;
    diff[a - from]! += 1;
    diff[e - from + 1]! -= 1;
  }
  const out = new Int32Array(to - from + 1);
  let running = 0;
  for (let i = 0; i < out.length; i++) {
    running += diff[i]!;
    out[i] = running;
  }
  return out;
}

export interface ProjectItems {
  project: Project;
  items: Item[];
}

export type ClosingStatus = 'past-end' | 'this-month' | 'next-month' | null;

/** How soon a project is due to close, going by its end date. */
export function closingStatus(end: string, today: number): ClosingStatus {
  const e = toDay(end);
  if (e < today) return 'past-end';
  const from = fromDay(today);
  const to = fromDay(e);
  const months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  return months === 0 ? 'this-month' : months === 1 ? 'next-month' : null;
}

/** Open items running at any point in [from, to], grouped by project in the dropdown's order. */
export function itemsRunningIn(b: Board, from: number, to: number): ProjectItems[] {
  return activeProjects(b)
    .map((project) => ({
      project,
      items: itemsInProject(b, project.id).filter((it) => {
        const r = itemRange(b, it);
        return r !== null && r.s <= to && r.e >= from;
      }),
    }))
    .filter((group) => group.items.length > 0);
}

/** The busiest day within each column. */
export function busiestDays(daily: Int32Array, from: number, columns: Bucket[]): number[] {
  return columns.map((c) => {
    let max = 0;
    for (let i = c.s - from; i <= c.e - from; i++) max = Math.max(max, daily[i] ?? 0);
    return max;
  });
}

export interface Candidate {
  member: Member;
  /** Other items this person already holds in the same project. */
  inProject: number;
}

/** Everyone who could take an item, in team order. */
export function candidatesFor(b: Board, it: Item, range: DayRange): Candidate[] {
  const sameProject = itemsInProject(b, it.projectId);
  return sortedMembers(b)
    .filter((member) => canTake(member, range) || member.id === it.memberId)
    .map((member) => ({
      member,
      inProject: sameProject.filter((x) => x.memberId === member.id && x.id !== it.id).length,
    }));
}

/** From the earliest open project or item to the latest. Null when nothing is open. */
export function boardSpan(b: Board): DayRange | null {
  const open = b.projects.filter((p) => !p.closedAt);
  if (!open.length) return null;
  const days: number[] = [];
  for (const p of open) {
    days.push(toDay(p.start), toDay(p.end));
    for (const it of b.items) {
      if (it.projectId !== p.id) continue;
      const r = itemRange(b, it);
      if (r) days.push(r.s, r.e);
    }
  }
  return { s: Math.min(...days), e: Math.max(...days) };
}

export const formatLoad = (x: number): string => String(Math.round(x * 10) / 10);

export const heatClass = (x: number): string =>
  x <= 0 ? 'h0' : x <= 1 ? 'h1' : x <= 2 ? 'h2' : x <= 3 ? 'h3' : x <= 5 ? 'h4' : 'h5';

/** Open items that run past a last working day and will need someone new. */
export function itemsToReassign(b: Board, memberId: string, lastDay: string): Item[] {
  const last = toDay(lastDay);
  return activeItemsOf(b, memberId).filter((it) => {
    const r = itemRange(b, it);
    return r !== null && r.e > last;
  });
}

const CONTINUED = ' (continued)';

/**
 * Records a departure. An item already under way is split at the last day: the person keeps the
 * part they worked, and the rest becomes a new unassigned item. Work that had not started is
 * simply unassigned. Closed projects stay as they were.
 */
export function markLeft(b: Board, memberId: string, lastDay: string, newId: () => string, onlyProject?: string): Board {
  const last = toDay(lastDay);
  const affected = new Set(itemsToReassign(b, memberId, lastDay).filter((it) => !onlyProject || it.projectId === onlyProject).map((it) => it.id));
  const items: Item[] = [];
  for (const it of b.items) {
    const r = itemRange(b, it);
    if (!affected.has(it.id) || !r) {
      items.push(it);
    } else if (r.s > last) {
      items.push({ ...it, memberId: null });
    } else {
      items.push({ ...it, start: formatDay(r.s), end: lastDay });
      items.push({
        id: newId(),
        projectId: it.projectId,
        no: (it.no ?? 0) + 0.01,
        title: it.title.endsWith(CONTINUED) ? it.title : `${it.title}${CONTINUED}`,
        start: formatDay(last + 1),
        end: formatDay(r.e),
        memberId: null,
      });
    }
  }
  return { ...b, items, members: b.members.map((m) => (m.id === memberId ? { ...m, leftOn: lastDay } : m)) };
}

/**
 * Moves a project's end date later, and the items that ended on the old date with it. If an item's
 * owner leaves before the new date, they keep the part up to their last day and the rest needs someone.
 */
export function extendProject(b: Board, projectId: string, end: string, newId: () => string): Board {
  const project = b.projects.find((p) => p.id === projectId);
  if (!project) return b;
  const moving = new Set(b.items.filter((i) => i.projectId === projectId && i.end === project.end).map((i) => i.id));
  let next: Board = {
    ...b,
    projects: b.projects.map((p) => (p.id === projectId ? { ...p, end } : p)),
    items: b.items.map((i) => (moving.has(i.id) ? { ...i, end } : i)),
  };
  for (const m of b.members) {
    // Items with no end date of their own follow the project, so they are affected too.
    const owns = b.items.some((i) => i.memberId === m.id && (moving.has(i.id) || (i.projectId === projectId && !i.end)));
    if (owns && m.leftOn && toDay(m.leftOn) < toDay(end)) next = markLeft(next, m.id, m.leftOn, newId, projectId);
  }
  return next;
}

/**
 * Takes back one action on a list of items: `before` and `after` are the items it started from and
 * ended with. Items it created go, and the dates and owners it changed return. Anything done since,
 * such as a new item or a new name, stays.
 */
export function revertItems(current: Item[], before: Item[], after: Item[]): Item[] {
  const was = new Map(before.map((i) => [i.id, i]));
  const created = new Set(after.filter((i) => !was.has(i.id)).map((i) => i.id));
  const changed = new Set(after.filter((i) => {
    const old = was.get(i.id);
    return old && (old.start !== i.start || old.end !== i.end || old.memberId !== i.memberId);
  }).map((i) => i.id));
  return current.filter((i) => !created.has(i.id)).map((i) => {
    const old = was.get(i.id);
    return old && changed.has(i.id) ? { ...i, start: old.start, end: old.end, memberId: old.memberId } : i;
  });
}
