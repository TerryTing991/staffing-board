import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp } from './app';

const wait = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms));
const q = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const qa = <T extends HTMLElement = HTMLElement>(sel: string): T[] => [...document.querySelectorAll<T>(sel)];
const tab = async (view: string): Promise<void> => { q(`[data-view=${view}]`).click(); await wait(); };
const candidates = (): string[] => qa('#candWrap tbody tr:not(.detail) .expander').map((b) => b.textContent ?? '');
const projectOptions = (): HTMLElement[] => qa('#projectList [role=option]');
describe('a planning session', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 6, 9));
    const html = readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    vi.stubGlobal('fetch', async () => new Response(readFileSync('public/example-40.json', 'utf8')));
    localStorage.clear();
    startApp();
  });
  afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('welcomes a first-time visitor', () => {
    expect(q('.welcome h3').textContent).toContain('See who has room');
  });

  it('loads the example and lists every project in the dropdown', async () => {
    q('#welcomeExample').click();
    await wait(80);
    expect(projectOptions()).toHaveLength(40);
    expect(q('#projectSelectLabel').textContent).toBe('Project (40 active)');
    expect(q('#pageNotes').textContent).toContain('example data');
    expect(q('#pageNotes').hidden).toBe(false);
    expect(q('#banner').hidden).toBe(true);
    expect(q('#banner').compareDocumentPosition(q('#pageNotes')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(q('#view-data').compareDocumentPosition(q('#pageNotes')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('staffing-board') ?? '{}').items).toHaveLength(354);
  });

  it('staffs a new project from the load grid, moving to the next item each time', async () => {
    q('#toggleNew').click();
    q<HTMLInputElement>('#npName').value = 'New launch';
    q<HTMLInputElement>('#npStart').value = '2027-03-01';
    q<HTMLInputElement>('#npEnd').value = '2027-06-30';
    q<HTMLInputElement>('#npCount').value = '3';
    q('#newProject').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait();
    await tab('assign');
    expect(q('#candWrap h2').textContent).toBe('New launch: Item 1');
    expect(candidates()).toHaveLength(29);
    const order = candidates();
    q('#candWrap [data-assign]').click();
    await wait();
    expect(q('#candWrap h2').textContent).toBe('New launch: Item 2');
    expect(q('#projectButton').textContent).toContain('1/3 assigned');
    expect(candidates()).toEqual(order);
  });

  it('shows one column per week and fades weeks outside the item', () => {
    const heads = qa('#candWrap thead tr:nth-child(2) th');
    const [start, end] = ['2027-03-01', '2027-06-30'];
    const row = q('#candWrap tbody tr');
    const cells = [...row.querySelectorAll('.cell')];
    expect(cells).toHaveLength(heads.length);
    expect(heads.length).toBeGreaterThan(50);
    for (const cell of cells) {
      const [a, z] = (cell.querySelector('span')?.getAttribute('data-week') ?? '').split(' to ') as [string, string];
      expect(cell.classList.contains('dim')).toBe(z < start! || a > end!);
    }
    expect(q('#candWrap .legend')).toBeNull();
  });

  it('outlines the item weeks in the plan table, not this week', () => {
    expect(qa('#candWrap .this-week')).toHaveLength(0);
    const heads = qa('#candWrap thead tr:nth-child(2) th');
    const framed = heads.filter((h) => h.classList.contains('frame-t'));
    expect(framed).toEqual(heads.filter((h) => h.classList.contains('in-item')));
    expect(framed[0]!.classList.contains('frame-l')).toBe(true);
    expect(framed.at(-1)!.classList.contains('frame-r')).toBe(true);
    const rows = qa('#candWrap tbody tr');
    expect(rows.at(-1)!.querySelectorAll('.cell.frame-b')).toHaveLength(framed.length);
    expect(rows[0]!.querySelectorAll('.cell.frame-b')).toHaveLength(0);
    expect(rows[0]!.querySelectorAll('.cell.frame-l')).toHaveLength(1);
    expect(rows[0]!.querySelectorAll('.cell.frame-r')).toHaveLength(1);
  });

  it('undoes an assignment', async () => {
    q('#candWrap [data-assign]').click();
    await wait();
    q('#toast button').click();
    await wait();
    expect(qa('#itemsWrap tbody tr')[1]!.querySelector('.who-name')?.textContent).toBe('Unassigned');
    expect(q('#candWrap h2').textContent).toBe('New launch: Item 2');
  });

  it('shows Assign buttons only while the selected item needs someone', async () => {
    const owned = qa('#itemsWrap tbody tr')[0]!;
    owned.click();
    await wait();
    expect(qa('#candWrap [data-assign]')).toHaveLength(0);
    expect(q('#candWrap thead th.c-act')).toBeNull();
    expect(qa('#candWrap [data-unassign]')).toHaveLength(0);
    expect(q('#candWrap tbody').textContent).not.toContain('Reassign');
    owned.querySelector<HTMLElement>('[data-unassign-item]')!.click();
    await wait();
    expect(qa('#candWrap [data-assign]')).toHaveLength(29);
    expect(q('#candWrap [data-assign]').textContent).toBe('Assign');
    q('#toast button').click();
    await wait();
    expect(qa('#candWrap [data-assign]')).toHaveLength(0);
  });

  it('lets a date pass through earlier values while it is typed, and settles it on leaving', async () => {
    const end = q<HTMLInputElement>('#itemsWrap tbody tr input[data-field="end"]');
    const id = end.closest('tr')!.getAttribute('data-item');
    const saved = (): string => JSON.parse(localStorage.getItem('staffing-board') ?? '{}').items.find((i: { id: string }) => i.id === id).end;
    const type = (value: string): void => {
      end.value = value;
      end.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const leave = (): void => { end.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); };
    end.focus();
    // Typing 12 in the month reports January first, which is before the start date.
    type('2027-01-28');
    expect(end.value).toBe('2027-01-28');
    expect(saved()).toBe('2027-06-30');
    type('2027-12-28');
    expect(saved()).toBe('2027-12-28');
    leave();
    expect(end.value).toBe('2027-12-28');

    end.focus();
    type('2027-01-28');
    leave();
    expect(end.value).toBe('2027-12-28');
    expect(q('#toast').textContent).toContain('cannot be before');

    end.focus();
    type('0020-12-28');
    expect(saved()).toBe('2027-12-28');
    leave();
    expect(end.value).toBe('2027-12-28');
    expect(q('#toast').textContent).toContain('like 2026-12-28');

    end.focus();
    type('2027-06-30');
    leave();
    end.blur();
    await wait();
  });

  it('uses plain text date fields with an English calendar', async () => {
    await tab('plan');
    expect(qa('input[type=date]')).toHaveLength(0);
    expect(q('#newProject').hasAttribute('novalidate')).toBe(true);
    const end = q<HTMLInputElement>('#itemsWrap tbody tr input[data-field="end"]');
    expect(end.placeholder).toBe('YYYY-MM-DD');
    const popup = q('#datePopup');
    end.focus();
    end.click();
    expect(popup.hidden).toBe(false);
    expect(popup.textContent).toContain('Jun 2027');
    expect(popup.textContent).toContain('Mo');
    expect(popup.querySelector('.selected')?.textContent).toBe('30');
    q('[data-cal=next]').click();
    expect(popup.textContent).toContain('Jul 2027');
    q('[data-day="2027-07-15"]').click();
    await wait();
    expect(popup.hidden).toBe(true);
    expect(end.value).toBe('2027-07-15');
    const stored = (): { id: string; end: string }[] => JSON.parse(localStorage.getItem('staffing-board') ?? '{}').items;
    const id = end.closest('tr')!.getAttribute('data-item');
    expect(stored().find((i) => i.id === id)?.end).toBe('2027-07-15');

    end.click();
    for (let i = 0; i < 5; i++) q('[data-cal=prev]').click();
    q('[data-day="2027-02-15"]').click();
    expect(q('#toast').textContent).toContain('cannot be before');
    expect(end.value).toBe('2027-07-15');

    end.value = '2027/6/30';
    end.dispatchEvent(new Event('change', { bubbles: true }));
    expect(end.value).toBe('2027-06-30');
    expect(stored().find((i) => i.id === id)?.end).toBe('2027-06-30');
    end.blur();
    await wait();
    await tab('assign');
  });

  it('lists every item in the period when a name is opened, including the selected one', async () => {
    qa('#itemsWrap tbody tr')[0]!.click();
    await wait();
    const owner = q('#candWrap tr.current');
    owner.querySelector<HTMLElement>('.expander')!.click();
    await wait();
    const items = qa('#candWrap .detail li');
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(owner.querySelector('.tag.owner')?.textContent ?? q('#candWrap tr.current .tag.owner').textContent).toBe('Assigned');
    expect(qa('#candWrap tr.current')).toHaveLength(1);
    const selected = items.filter((li) => li.textContent?.includes('This item'));
    expect(selected).toHaveLength(1);
    expect(selected[0]!.textContent).toContain('New launch: Item 1');
    q('#candWrap tr.current .expander').click();
    await wait();
  });

  it('unassigns from the item list, selects the item, and can undo it', async () => {
    const whoOf = (): HTMLElement => q('#itemsWrap tbody tr .who-name');
    const owner = whoOf()?.textContent;
    expect(qa('#itemsWrap tbody tr')[2]!.querySelector('[data-unassign-item]')).toBeNull();
    expect(qa('#itemsWrap [data-reassign]')).toHaveLength(0);
    q('#itemsWrap tbody tr [data-unassign-item]').click();
    await wait();
    expect(whoOf().textContent).toBe('Unassigned');
    expect(q('#candWrap h2').textContent).toBe('New launch: Item 1');
    expect(q('#projectButton').textContent).toContain('0/3 assigned');
    expect(q('#toast').textContent).toContain(`Unassigned Item 1 from ${owner}`);
    q('#toast button').click();
    await wait();
    expect(whoOf()?.textContent).toBe(owner);
    expect(q('#projectButton').textContent).toContain('1/3 assigned');
  });

  it('moves a closed project out of the dropdown, and back when it is reopened', async () => {
    await tab('overview');
    const closeButton = q(`[data-close-project="${JSON.parse(localStorage.getItem('staffing-board') ?? '{}').projects.find((p: { name: string }) => p.name === 'New launch').id}"]`);
    closeButton.click();
    closeButton.click();
    await wait();
    expect(q('#projectSelectLabel').textContent).toBe('Project (40 active)');
    expect(projectOptions().some((o) => o.textContent?.includes('New launch'))).toBe(false);
    await tab('closed');
    expect(q('#closedList').textContent).toContain('New launch');
    q('[data-reopen]').click();
    await wait();
    expect(q('#projectSelectLabel').textContent).toBe('Project (41 active)');
    await tab('assign');
  });

  it('loads the example with its team changes already in place', async () => {
    await tab('load');
    const row = (name: string): HTMLElement | undefined => qa('#view-load tbody tr').find((r) => r.querySelector('.expander')?.textContent === name);
    expect(row('Gia')).toBeUndefined();
    expect(row('Uma')).toBeUndefined();
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const leaving = stored.members.find((m: { name: string }) => m.name === 'Owen').leftOn as string;
    expect(leaving > '2026-11-06').toBe(true);
    expect(row('Owen')?.textContent).toContain(`Leaves ${leaving}`);
    expect(row('Owen')?.querySelectorAll('.cell.off').length).toBeGreaterThan(0);
    expect(row('Elio')).toBeDefined();
    expect(row('Faye')?.querySelector('.tag')).toBeNull();
    const faye = [...row('Faye')!.querySelectorAll('.cell span')].map((c) => c.textContent);
    expect(faye[0]).toBe('–');
    expect(faye.at(-1)).not.toBe('–');
    await tab('assign');
    q('#projectButton').click();
    expect(q('#projectList .picker-group').textContent).toContain('Needs assignment');
    q('#projectButton').click();
    await tab('data');
    expect(q('#memberList').textContent).toContain('Left 2026-10-16');
    expect(q('#memberList').textContent).toContain('Leaves 2026-12-18');
    await tab('assign');
  });

  it('splits planning into a Projects tab and an Assign tab that share the project', async () => {
    await tab('plan');
    expect(q('#view-assign').hidden).toBe(true);
    expect(q('#view-plan').contains(q('#projectButton'))).toBe(true);
    const current = q('#projectButton').textContent;
    const open = q('#itemsWrap [data-go-assign]');
    const itemId = open.dataset.goAssign as string;
    open.click();
    await wait();
    expect(q('#view-plan').hidden).toBe(true);
    expect(q('#view-assign').hidden).toBe(false);
    expect(q('#view-assign').contains(q('#projectButton'))).toBe(true);
    expect(q('#projectButton').textContent).toBe(current);
    const select = q<HTMLSelectElement>('#itemSelect');
    expect(select.value).toBe(itemId);
    expect(select.selectedOptions[0]?.textContent).toContain('Unassigned');
    expect(qa('#candWrap [data-assign]').length).toBeGreaterThan(0);
    const assigned = [...select.options].find((o) => !o.textContent?.includes('Unassigned'))!;
    select.value = assigned.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await wait();
    expect(q('#candWrap h2').textContent).toContain(assigned.textContent?.split(':')[0]);
    expect(qa('#candWrap [data-assign]')).toHaveLength(0);
    expect(q('#candWrap').textContent).toContain('Assigned to');
    q('#candWrap [data-unassign-item]').click();
    await wait();
    expect(select.selectedOptions[0]?.textContent).toContain('Unassigned');
    expect(qa('#candWrap [data-assign]').length).toBeGreaterThan(0);
    q('#toast button').click();
    await wait();
    expect(select.selectedOptions[0]?.textContent).not.toContain('Unassigned');
  });

  it('lists every project in the Overview, soonest to close first, with its closing month marked', async () => {
    await tab('overview');
    expect(q('#view-overview').hidden).toBe(false);
    expect(q('#view-plan').hidden).toBe(true);
    expect(qa('.tabs button').map((b) => b.textContent)).toEqual(['Overview', 'Items', 'Assign', 'Team load', 'Weekly', 'Closed projects', 'Team & data']);
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const open = stored.projects.filter((p: { closedAt?: string }) => !p.closedAt);
    const rows = qa('#overviewList tbody tr');
    expect(rows).toHaveLength(open.length);
    const ends = rows.map((r) => r.children[2]?.textContent ?? '');
    expect(ends).toEqual([...ends].sort());
    const closing = (r: HTMLElement): string => r.children[3]?.textContent ?? '';
    rows.forEach((r, i) => {
      const end = ends[i]!;
      const expected = end < '2026-11-06' ? 'Past end date' : end <= '2026-11-30' ? 'Closes this month' : end <= '2026-12-31' ? 'Closes next month' : '';
      expect(closing(r)).toBe(expected);
    });
    expect(rows.some((r) => closing(r) === 'Closes next month')).toBe(true);
    for (const r of rows) {
      const [done, total] = (r.children[4]?.textContent ?? '').split('/').map(Number);
      expect(Boolean(r.querySelector('.open-count'))).toBe(done! < total!);
    }
    expect(q('#overviewList .open-count')).not.toBeNull();
    const nextMonth = rows.filter((r) => closing(r) === 'Closes next month').length;
    const thisMonth = rows.filter((r) => closing(r) === 'Closes this month').length;
    expect(q('#overviewCount').textContent).toBe(`${open.length} active, ${thisMonth} closing this month, ${nextMonth} next month`);
    expect(qa('#view-plan #closeProject, #view-plan #delProject, #view-plan #toggleNew')).toHaveLength(0);

    const link = q('#overviewList [data-open-project]');
    const name = link.textContent;
    link.click();
    await wait();
    expect(q('#view-plan').hidden).toBe(false);
    expect(q<HTMLInputElement>('[data-pfield=name]').value).toBe(name);
    await tab('overview');

    const row = (): HTMLElement => q('#overviewList tbody tr:last-child');
    const lastName = row().querySelector('[data-open-project]')?.textContent;
    const close = row().querySelector<HTMLElement>('[data-close-project]')!;
    close.click();
    expect(close.textContent).toMatch(/Confirm close|Close with \d+ unassigned/);
    close.click();
    await wait();
    expect(qa('#overviewList tbody tr')).toHaveLength(open.length - 1);
    expect(q('#overviewList').textContent).not.toContain(lastName);
    q('#toast button').click();
    await wait();
    expect(qa('#overviewList tbody tr')).toHaveLength(open.length);
    await tab('assign');
  });

  it('extends a project from the Overview, moving items that ended with it, and can undo it', async () => {
    await tab('overview');
    const stored = (): { projects: { id: string; name: string; end: string }[]; items: { id: string; projectId: string; end: string }[] } => JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const row = (id: string): HTMLElement => q(`#overviewList [data-open-project="${id}"]`).closest('tr')!;
    const first = q('#overviewList tbody tr');
    const id = first.querySelector<HTMLElement>('[data-open-project]')!.dataset.openProject as string;
    const before = stored().projects.find((p) => p.id === id)!.end;
    const items = stored().items.filter((i) => i.projectId === id);
    const ending = items.filter((i) => i.end === before);
    const staying = items.filter((i) => i.end !== before);
    expect(ending.length).toBeGreaterThan(0);
    expect(staying.length).toBeGreaterThan(0);
    expect(first.children[3]?.textContent).toBe('Closes this month');
    const buttons = [...first.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons.slice(-3)).toEqual(['Close project', 'Delete project', 'Extend']);

    const open = (): void => { q(`[data-extend-project="${id}"]`).click(); };
    const enter = (value: string): void => {
      const input = q<HTMLInputElement>('#extendDate');
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      q('#extendSave').click();
    };
    open();
    expect(q<HTMLInputElement>('#extendDate').value).toBe(before);
    enter(before);
    expect(q('#toast').textContent).toContain('after the current end');
    expect(stored().projects.find((p) => p.id === id)!.end).toBe(before);
    enter('soon');
    expect(q('#toast').textContent).toContain('like 2026-12-28');
    expect(stored().projects.find((p) => p.id === id)!.end).toBe(before);
    q('#extendCancel').click();
    expect(q('#extendDate')).toBeNull();

    open();
    enter('2027/9/30');
    await wait();
    expect(stored().projects.find((p) => p.id === id)!.end).toBe('2027-09-30');
    const endOf = (itemId: string): string | undefined => stored().items.find((i) => i.id === itemId)?.end;
    for (const it of ending) expect(endOf(it.id)).toBe('2027-09-30');
    for (const it of staying) expect(endOf(it.id)).toBe(it.end);
    expect(q('#toast').textContent).toContain(`with ${ending.length} item`);
    expect(q('#extendDate')).toBeNull();
    expect(row(id).children[2]?.textContent).toBe('2027-09-30');
    expect(row(id).children[3]?.textContent).toBe('');
    expect(q('#overviewList tbody tr')).not.toBe(row(id));
    expect(q('#toast').textContent).toContain('Extended');
    q('#toast button').click();
    await wait();
    expect(stored().projects.find((p) => p.id === id)!.end).toBe(before);
    for (const it of items) expect(endOf(it.id)).toBe(it.end);
    expect(stored().items.filter((i) => i.projectId === id)).toHaveLength(items.length);
    expect(row(id).children[3]?.textContent).toBe('Closes this month');
    await tab('assign');
  });

  it('keeps edits made after an action when that action is undone', async () => {
    await tab('overview');
    const stored = (): { members: { name: string; leftOn?: string | null }[]; items: { id: string; projectId: string; title: string; end: string }[]; projects: { id: string; end: string }[] } => JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const id = q('#overviewList tbody tr [data-extend-project]').dataset.extendProject as string;
    const end = stored().projects.find((p) => p.id === id)!.end;
    q(`[data-extend-project="${id}"]`).click();
    const input = q<HTMLInputElement>('#extendDate');
    input.value = '2030-01-15';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    q('#extendSave').click();
    await wait();
    q(`[data-open-project="${id}"]`).click();
    await wait();
    q('#addItem').click();
    await wait();
    const count = stored().items.filter((i) => i.projectId === id).length;
    q('#toast button').click();
    await wait();
    expect(stored().items.filter((i) => i.projectId === id)).toHaveLength(count);
    expect(stored().projects.find((p) => p.id === id)!.end).toBe(end);
    const added = q(`[data-del-item="${stored().items.filter((i) => i.projectId === id).at(-1)!.id}"]`);
    added.click();
    added.click();
    await wait();

    await tab('data');
    q('[aria-label="Cara is leaving"]').click();
    const date = q<HTMLInputElement>('#leavingDate');
    date.value = '2027-01-15';
    date.dispatchEvent(new Event('change', { bubbles: true }));
    q('#leavingConfirm').click();
    await wait();
    const dan = q<HTMLInputElement>('#memberList input[value="Dan"]');
    dan.value = 'Daniel';
    dan.dispatchEvent(new Event('change', { bubbles: true }));
    await wait();
    q('#toast button').click();
    await wait();
    expect(stored().members.map((m) => m.name)).toContain('Daniel');
    expect(stored().members.find((m) => m.name === 'Cara')?.leftOn ?? null).toBeNull();
    const back = q<HTMLInputElement>('#memberList input[value="Daniel"]');
    back.value = 'Dan';
    back.dispatchEvent(new Event('change', { bubbles: true }));
    await wait();
    await tab('assign');
  });

  it('lists this week and next week, with who is on each item', async () => {
    await tab('week');
    expect(q('#view-week').hidden).toBe(false);
    expect(q('#view-plan').hidden).toBe(true);
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const panels = qa('#view-week .sheet');
    expect(panels.map((p) => p.querySelector('h2')?.textContent)).toEqual(['This week', 'Next week']);
    expect(panels[0]?.textContent).toContain('2026-11-02 to 2026-11-08');
    expect(panels[1]?.textContent).toContain('2026-11-09 to 2026-11-15');
    panels.forEach((panel, i) => {
      const from = i === 0 ? '2026-11-02' : '2026-11-09';
      const to = i === 0 ? '2026-11-08' : '2026-11-15';
      const closed = new Set(stored.projects.filter((p: { closedAt?: string }) => p.closedAt).map((p: { id: string }) => p.id));
      const expected = stored.items.filter((it: { start: string; end: string; projectId: string }) => it.start <= to && it.end >= from && !closed.has(it.projectId));
      expect(expected.length).toBeGreaterThan(0);
      expect(panel.querySelectorAll('tbody tr')).toHaveLength(expected.length);
      expect(panel.textContent).toContain(`${expected.length} items`);
    });
    expect(q('#view-week').textContent).toContain('Unassigned');
    const first = q('#view-week tbody tr');
    expect(first.querySelector('.week-project')?.getAttribute('rowspan')).toBeTruthy();
    await tab('assign');
  });

  it('shows the whole team week by week, from the earliest project to the latest', async () => {
    await tab('load');
    expect(qa('#view-load tbody tr')).toHaveLength(30);
    expect(q('.stats')).toBeNull();
    expect(q('#view-load .legend')).toBeNull();
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const open = stored.projects.filter((p: { closedAt?: string }) => !p.closedAt);
    const first = open.map((p: { start: string }) => p.start).sort()[0] as string;
    const last = open.map((p: { end: string }) => p.end).sort().at(-1) as string;
    const titles = qa('#view-load tbody tr:first-child .cell span').map((c) => c.getAttribute('data-week') ?? '');
    const [firstStart, firstEnd] = titles[0]!.split(' to ') as [string, string];
    const [lastStart, lastEnd] = titles.at(-1)!.split(' to ') as [string, string];
    expect(firstStart <= first && first <= firstEnd).toBe(true);
    expect(lastStart <= last && last <= lastEnd).toBe(true);
    expect(new Date(`${firstStart}T00:00:00Z`).getUTCDay()).toBe(1);
    for (const gone of ['Next free', 'Free in', 'Free for', 'Last item ends']) expect(q('#view-load thead').textContent).not.toContain(gone);
    expect(q('#view-load thead').textContent).not.toContain('Today');
    expect(q('#minGap')).toBeNull();
    const busy = qa('#view-load .cell span').find((c) => c.textContent === '2')!;
    expect(busy.getAttribute('title')?.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(busy.getAttribute('title')).toMatch(/^[^\n]+: Item \d+/);
    for (const row of qa('#view-load tbody tr')) {
      const weekly = [...row.querySelectorAll('.cell:not(.off) span')].map((c) => Number(c.textContent));
      expect(Number(row.querySelector('.max-load')?.textContent)).toBe(Math.max(...weekly));
    }
    expect(qa('#view-load thead th.this-week')).toHaveLength(1);
    await tab('assign');
  });

  it('opens the project list, filters it and picks with the keyboard', async () => {
    const button = q<HTMLButtonElement>('#projectButton');
    const panel = q('#projectPanel');
    const search = q<HTMLInputElement>('#projectSearch');
    const key = (k: string): void => { search.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); };
    expect(panel.hidden).toBe(true);
    button.click();
    expect(panel.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(search);

    search.value = 'new lau';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(projectOptions().map((o) => o.querySelector('.picker-name')?.textContent)).toEqual(['New launch']);
    search.value = 'no such project';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(projectOptions()).toHaveLength(0);
    expect(q('#projectList').textContent).toContain('No project matches');

    search.value = 'new lau';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    key('Enter');
    await wait();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(q('#candWrap h2').textContent).toContain('New launch');
    expect(projectOptions()).toHaveLength(41);
  });

  it('closes the list on Escape and on a click elsewhere', () => {
    const panel = q('#projectPanel');
    q('#projectButton').click();
    q('#projectSearch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
    q('#projectButton').click();
    q('h1').click();
    expect(panel.hidden).toBe(true);
  });

  it('does not rewrite the project list when nothing changed, or while it is open', async () => {
    const list = q('#projectList');
    let rewrites = 0;
    const observer = new MutationObserver(() => { rewrites++; });
    observer.observe(list, { childList: true });
    q('[data-view=plan]').click();
    await wait();
    expect(rewrites).toBe(0);

    q('#projectButton').click();
    await wait();
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    const open = stored.items.find((i: { memberId: string | null }) => !i.memberId);
    open.memberId = stored.members[0].id;
    localStorage.setItem('staffing-board', JSON.stringify(stored));
    window.dispatchEvent(new StorageEvent('storage', { key: 'staffing-board' }));
    await wait();
    expect(rewrites).toBe(0);

    q('#projectSearch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait();
    expect(rewrites).toBeGreaterThan(0);
    observer.disconnect();
  });

  it('escapes names so saved text cannot become markup', async () => {
    await tab('data');
    q<HTMLTextAreaElement>('#memberNames').value = '<img src=x onerror=alert(1)>';
    q('#addMembers').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait();
    await tab('assign');
    expect(q('#candWrap img')).toBeNull();
    expect(candidates()).toContain('<img src=x onerror=alert(1)>');
  });

  it('adds a new hire, who can take work straight away', async () => {
    await tab('data');
    q<HTMLTextAreaElement>('#memberNames').value = 'New Hire';
    q('#addMembers').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait();
    await tab('assign');
    expect(candidates()).toContain('New Hire');
    await tab('load');
    const hire = qa('#view-load tbody tr').find((r) => r.querySelector('.expander')?.textContent === 'New Hire')!;
    expect([...hire.querySelectorAll('.cell span')].every((c) => c.textContent === '0' && !c.hasAttribute('title'))).toBe(true);
    await tab('assign');
  });

  it('hands a leaver\'s work back for reassignment, and can undo it', async () => {
    await tab('data');
    const ava = qa<HTMLInputElement>('#memberList input[data-member]').find((i) => i.value === 'Ava')!;
    const row = ava.closest('.row')!;
    row.querySelector<HTMLElement>('[data-leave]')!.click();
    q<HTMLInputElement>('#leavingDate').value = '2026-12-01';
    q('#leavingDate').dispatchEvent(new Event('change', { bubbles: true }));
    const preview = q('#leavingPreview').textContent ?? '';
    expect(preview).toMatch(/\d+ items? will need someone new/);
    const count = Number(preview.split(' ')[0]);
    q('#leavingConfirm').click();
    await wait();
    expect(q('#memberList .sub').textContent).toContain('(4)');
    expect(q('#toast').textContent).toContain('Ava is marked as leaving');
    await tab('assign');
    expect(candidates()).not.toContain('Ava');
    const stored = JSON.parse(localStorage.getItem('staffing-board') ?? '{}');
    expect(stored.members.find((m: { name: string }) => m.name === 'Ava').leftOn).toBe('2026-12-01');
    expect(q('#projectList .picker-group').textContent).toContain('Needs assignment');
    await tab('load');
    expect(q('#view-load').textContent).toContain('Leaves 2026-12-01');
    expect(count).toBeGreaterThan(0);
    q('#toast button').click();
    await wait();
    await tab('data');
    expect(q('#memberList .sub').textContent).toContain('(3)');
    await tab('assign');
    expect(candidates()).toContain('Ava');
  });

  it('brings someone back', async () => {
    await tab('data');
    const row = qa<HTMLInputElement>('#memberList input[data-member]').find((i) => i.value === 'Ben')!.closest('.row')!;
    row.querySelector<HTMLElement>('[data-leave]')!.click();
    q('#leavingConfirm').click();
    await wait();
    expect(q('#memberList .sub').textContent).toContain('(4)');
    q('[aria-label="Bring back Ben"]').click();
    await wait();
    expect(q('#memberList .sub').textContent).toContain('(3)');
    await tab('assign');
  });

  it('keeps a joining date for each person, and offers only work from that day on', async () => {
    await tab('data');
    const joined = (): HTMLInputElement => q<HTMLInputElement>('[aria-label="New Hire joined on"]');
    const stored = (): unknown => JSON.parse(localStorage.getItem('staffing-board') ?? '{}').members.find((m: { name: string }) => m.name === 'New Hire').joinedOn;
    const enter = async (value: string): Promise<void> => {
      const el = joined();
      el.focus();
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
      await wait();
    };
    expect(joined().value).toBe('');
    await enter('2100-01-04');
    expect(stored()).toBe('2100-01-04');
    expect(joined().value).toBe('2100-01-04');
    await tab('assign');
    expect(candidates()).not.toContain('New Hire');
    await tab('load');
    const row = qa('#view-load tbody tr').find((r) => r.querySelector('.expander')?.textContent === 'New Hire')!;
    expect(row.querySelector('.cell span')?.textContent).toBe('–');
    await tab('data');
    await enter('soon');
    expect(q('#toast').textContent).toContain('Enter a date');
    expect(joined().value).toBe('2100-01-04');
    expect(stored()).toBe('2100-01-04');
    await enter('');
    expect(stored()).toBeNull();
    await tab('assign');
    expect(candidates()).toContain('New Hire');
  });

  it('rejects a bad backup and leaves the data alone', async () => {
    await tab('data');
    q<HTMLTextAreaElement>('#importJson').value = '{"members":[]}';
    q('#doImport').click();
    q('#doImport').click();
    await wait();
    expect(q('#toast').textContent).toContain('needs members');
    expect(q('#memberCount').textContent).toBe('31 people');
  });

  it('keeps a copy of saved data it cannot read, and says so', async () => {
    const good = localStorage.getItem('staffing-board') ?? '';
    localStorage.setItem('staffing-board', '{"members":"not a list"}');
    window.dispatchEvent(new StorageEvent('storage', { key: 'staffing-board' }));
    await wait();
    expect(localStorage.getItem('staffing-board-damaged')).toBe('{"members":"not a list"}');
    expect(q('#banner').textContent).toContain('could not be read');
    localStorage.setItem('staffing-board', good);
    window.dispatchEvent(new StorageEvent('storage', { key: 'staffing-board' }));
    await wait();
    expect(q('#banner').textContent).not.toContain('could not be read');
  });

  it('clears everything after a second click', async () => {
    q('#clearAll').click();
    await wait();
    expect(q('#memberCount').textContent).toBe('31 people');
    q('#clearAll').click();
    await wait();
    expect(q('#memberCount').textContent).toBe('0 people');
    expect(JSON.parse(localStorage.getItem('staffing-board') ?? '{}').projects).toEqual([]);
  });
});
