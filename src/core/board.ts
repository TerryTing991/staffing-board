export interface Member {
  id: string;
  name: string;
  order?: number;
  /** First working day. Blank for people who were already on the team. */
  joinedOn?: string | null;
  /** Last working day. The person stays in history but cannot take work that runs past it. */
  leftOn?: string | null;
}

export interface Project {
  id: string;
  name: string;
  start: string;
  end: string;
  /** Set when the project is closed. Its items then stop counting toward load. */
  closedAt?: string | null;
}

export interface Item {
  id: string;
  projectId: string;
  no?: number;
  title: string;
  /** Blank dates fall back to the project's dates. */
  start?: string | null;
  end?: string | null;
  memberId?: string | null;
}

export interface Board {
  members: Member[];
  projects: Project[];
  items: Item[];
}

export const emptyBoard = (): Board => ({ members: [], projects: [], items: [] });

export const sortedMembers = (b: Board): Member[] =>
  [...b.members].sort((x, y) => (x.order ?? 0) - (y.order ?? 0) || x.name.localeCompare(y.name));

export const itemsInProject = (b: Board, projectId: string | null): Item[] =>
  b.items.filter((i) => i.projectId === projectId).sort((x, y) => (x.no ?? 0) - (y.no ?? 0));

export const activeProjects = (b: Board): Project[] =>
  b.projects
    .filter((p) => !p.closedAt)
    .sort((x, y) => x.start.localeCompare(y.start) || x.name.localeCompare(y.name));

export const closedProjects = (b: Board): Project[] =>
  b.projects
    .filter((p) => p.closedAt)
    .sort((x, y) => String(y.closedAt).localeCompare(String(x.closedAt)));

export const memberName = (b: Board, id?: string | null): string | undefined =>
  b.members.find((m) => m.id === id)?.name;
