import type { Board } from './board';
import { formatDay, isCompleteDate, toDay } from './dates';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const validId = (x: unknown): x is string => typeof x === 'string' && ID.test(x);
const validDate = (x: unknown): boolean => typeof x === 'string' && isCompleteDate(x);
const optional = (x: unknown): boolean => x === null || x === undefined;

export const toBackupText = (b: Board): string => JSON.stringify(b, null, 1);

/** Validates a backup before it can replace anything. Throws with a message written for the user. */
export function parseBackup(text: string): Board {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  const d = j as Partial<Board> | null;
  if (!Array.isArray(d?.members) || !Array.isArray(d?.projects) || !Array.isArray(d?.items)) {
    throw new Error('A backup needs members, projects and items lists.');
  }
  const members = new Set<string>();
  const projects = new Set<string>();
  const items = new Set<string>();
  for (const m of d.members) {
    if (!validId(m?.id) || typeof m.name !== 'string' || !m.name) throw new Error('A person is missing an id or name.');
    if (!(optional(m.leftOn) || validDate(m.leftOn))) throw new Error(`${m.name} has an invalid last day.`);
    if (!(optional(m.joinedOn) || validDate(m.joinedOn))) throw new Error(`${m.name} has an invalid joining date.`);
    if (members.has(m.id)) throw new Error('Two people share the same id.');
    members.add(m.id);
  }
  for (const p of d.projects) {
    if (!validId(p?.id) || typeof p.name !== 'string' || !validDate(p.start) || !validDate(p.end)
      || !(optional(p.closedAt) || validDate(p.closedAt))) {
      throw new Error('A project has an invalid id, name or date.');
    }
    if (p.end < p.start) throw new Error(`${p.name} ends before it starts.`);
    if (projects.has(p.id)) throw new Error('Two projects share the same id.');
    projects.add(p.id);
  }
  for (const i of d.items) {
    if (!validId(i?.id) || !projects.has(i.projectId) || typeof i.title !== 'string'
      || !(optional(i.start) || validDate(i.start)) || !(optional(i.end) || validDate(i.end))) {
      throw new Error('An item has an invalid id, project or date.');
    }
    // Only dates set on the item itself. Blank ones follow the project, whose dates may have moved since.
    if (i.start && i.end && i.end < i.start) throw new Error(`${i.title} ends before it starts.`);
    if (items.has(i.id)) throw new Error('Two items share the same id.');
    items.add(i.id);
    if (!optional(i.memberId) && !members.has(i.memberId as string)) {
      throw new Error(`The person assigned to ${i.title} is not on the team list.`);
    }
  }
  return { members: d.members, projects: d.projects, items: d.items };
}

/** The day the bundled example data was written for. */
export const EXAMPLE_ANCHOR = '2026-11-06';

/** Moves every date so the example always looks current, whenever someone opens the demo. */
export function shiftDates(b: Board, days: number): Board {
  const move = <T extends string | null | undefined>(iso: T): T | string =>
    iso ? formatDay(toDay(iso) + days) : iso;
  return {
    members: b.members.map((m) => ({ ...m, joinedOn: move(m.joinedOn), leftOn: move(m.leftOn) })),
    projects: b.projects.map((p) => ({ ...p, start: move(p.start) as string, end: move(p.end) as string, closedAt: move(p.closedAt) })),
    items: b.items.map((i) => ({ ...i, start: move(i.start), end: move(i.end) })),
  };
}
