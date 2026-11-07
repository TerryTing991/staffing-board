import { EXAMPLE_ANCHOR, parseBackup, shiftDates, toBackupText } from '../core/backup';
import {
  activeProjects, closedProjects, emptyBoard, itemsInProject, memberName, sortedMembers,
  type Board, type Item, type Member, type Project,
} from '../core/board';
import { ISO_DATE, formatDay, isCompleteDate, normalizeDate, toDay, todayDay, weeks, type WeekColumn } from '../core/dates';
import {
  activeItemsOf, boardSpan, closingStatus, dailyLoad, extendProject, formatLoad, heatClass, isOffWeek, itemRange, itemsRunningIn, itemsToReassign, markLeft, revertItems,
  needsAssignment, busiestDays, candidatesFor, itemNamesInRange,
} from '../core/load';
import { closeDatePicker, isDatePickerOpen, startDatePicker } from './datePicker';

const STORAGE_KEY = 'staffing-board';
const DAMAGED_KEY = 'staffing-board-damaged';

let board: Board = emptyBoard();
let saveFailed = false;
let loadFailed = false;
const ui = {
  view: 'overview',
  projectId: null as string | null,
  itemId: null as string | null,
  /** Until the user picks a project, keep choosing the first one that needs work. */
  autoProject: true,
  openPlan: new Set<string>(),
  openLoad: new Set<string>(),
  openClosed: new Set<string>(),
  /** Scroll Team load to this week the next time it renders. */
  jumpToToday: false,
  /** The item the plan table last scrolled to, so it only moves when the item changes. */
  planItem: null as string | null,
  /** The person whose last day is being entered, and that date. */
  leaving: null as string | null,
  leavingDate: '',
  /** The project whose end date is being moved, and the date entered so far. */
  extending: null as string | null,
  extendDate: '',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const newId = (prefix: string): string => prefix + crypto.randomUUID().replace(/-/g, '');
const fmtIso = (iso?: string | null): string => (iso ? formatDay(toDay(iso)) : '');
const validRange = (a?: string | null, b?: string | null): boolean => !(a && b && toDay(b) < toDay(a));
const rangeText = (it: Item): string => {
  const r = itemRange(board, it);
  return r ? `${formatDay(r.s)} to ${formatDay(r.e)}` : '';
};

/* ---------- storage ---------- */

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
  changed();
}

function load(): void {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    board = raw ? parseBackup(raw) : emptyBoard();
    loadFailed = false;
  } catch {
    board = emptyBoard();
    loadFailed = raw !== null;
    // Keep what could not be read, so the next save cannot destroy it.
    try {
      if (raw !== null) localStorage.setItem(DAMAGED_KEY, raw);
    } catch { /* Nothing more can be done if storage is unavailable. */ }
  }
}

/* ---------- messages ---------- */

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string, undo?: () => void): void {
  const t = $('toast');
  t.textContent = '';
  t.hidden = false;
  const span = document.createElement('span');
  span.textContent = message;
  t.append(span);
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Undo';
    b.onclick = () => { t.hidden = true; undo(); };
    t.append(b);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 7000 : 4000);
}

/** Destructive actions ask for a second click on the same button instead of a dialog. */
function confirmClick(btn: HTMLElement, label: string, run: () => void): void {
  if (btn.dataset.armed) {
    delete btn.dataset.armed;
    btn.textContent = btn.dataset.orig ?? '';
    run();
    return;
  }
  btn.dataset.armed = '1';
  btn.dataset.orig = btn.textContent ?? '';
  btn.textContent = label;
  setTimeout(() => {
    if (btn.isConnected && btn.dataset.armed) {
      delete btn.dataset.armed;
      btn.textContent = btn.dataset.orig ?? '';
    }
  }, 4000);
}

/* ---------- rendering ---------- */

let renderTimer: ReturnType<typeof setTimeout> | undefined;
let pendingRender = false;
let pickerOpen = false;
let pickerHtml = '';
let pickerActive = -1;

const typingIn = (id: string): boolean => {
  if (isDatePickerOpen()) return true;
  const a = document.activeElement;
  return Boolean(a && $(id).contains(a) && a.matches('input,select,textarea'));
};

function changed(): void {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(renderAll, 20);
}

function renderAll(): void {
  renderBanner();
  renderProjectSelect();
  // A new end date being entered is not interrupted by a redraw.
  if (!typingIn('overviewList')) renderOverview();
  renderCandidates();
  renderLoad();
  renderWeekly();
  renderClosed();
  const team = board.members.filter((m) => !m.leftOn).length;
  $('memberCount').textContent = `${team} ${team === 1 ? 'person' : 'people'}`;
  // Leave fields alone while someone is typing in them. They catch up on blur.
  if (typingIn('itemsWrap') || typingIn('projectFields') || typingIn('memberList')) {
    pendingRender = true;
    return;
  }
  renderItems();
  renderMembers();
}

function renderBanner(): void {
  const b = $('banner');
  const notes: string[] = [];
  if (loadFailed) notes.push('<div class="note alert">Your saved board could not be read, so this page started empty. A copy was kept in this browser. Restore your latest backup under Team &amp; data, or report the problem on GitHub.</div>');
  if (saveFailed) notes.push('<div class="note alert">Your browser refused to save the latest changes. Download a backup now so they are not lost.</div>');
  b.innerHTML = notes.join('');
  b.hidden = !notes.length;
  const example = board.projects.some((p) => p.name.startsWith('Example'));
  const below = $('pageNotes');
  below.innerHTML = example ? '<div class="note">You are viewing example data. When you finish trying it, clear it under Team &amp; data and add your own team and projects.</div>' : '';
  below.hidden = !example;
}

function ensureSelection(): void {
  const projects = activeProjects(board);
  if (ui.autoProject || !projects.some((p) => p.id === ui.projectId)) {
    const open = projects.find((p) => itemsInProject(board, p.id).some((i) => needsAssignment(board, i)));
    const today = todayDay();
    const current = projects.find((p) => toDay(p.end) >= today);
    const pick = (open ?? current ?? projects[0])?.id ?? null;
    if (pick !== ui.projectId) {
      ui.projectId = pick;
      ui.itemId = null;
    }
  }
  const items = itemsInProject(board, ui.projectId);
  if (!items.some((i) => i.id === ui.itemId)) {
    ui.itemId = (items.find((i) => needsAssignment(board, i)) ?? items[0])?.id ?? null;
  }
}

const progress = (p: Project): string => {
  const items = itemsInProject(board, p.id);
  return `${items.filter((i) => !needsAssignment(board, i)).length}/${items.length}`;
};

function renderProjectSelect(): void {
  ensureSelection();
  const projects = activeProjects(board);
  const current = projects.find((p) => p.id === ui.projectId);
  const button = $<HTMLButtonElement>('projectButton');
  button.textContent = current ? `${current.name} (${progress(current)} assigned)` : 'No active projects';
  button.title = current?.name ?? '';
  button.disabled = !projects.length;
  $('projectSelectLabel').textContent = `Project (${projects.length} active)`;
  // Leave the list alone while it is open, so it does not jump under the pointer.
  if (!pickerOpen) renderProjectList();
}

function renderProjectList(): void {
  const search = $<HTMLInputElement>('projectSearch').value.trim().toLowerCase();
  const projects = activeProjects(board).filter((p) => p.name.toLowerCase().includes(search));
  const needs = projects.filter((p) => itemsInProject(board, p.id).some((i) => needsAssignment(board, i)));
  const done = projects.filter((p) => !needs.includes(p));
  const option = (p: Project): string => {
    const selected = p.id === ui.projectId;
    return `<button type="button" role="option" tabindex="-1" class="picker-option ${selected ? 'selected' : ''}" data-project="${esc(p.id)}" aria-selected="${selected}" title="${esc(p.name)}"><span class="picker-name">${esc(p.name)}</span><span class="num">${progress(p)}</span></button>`;
  };
  const group = (label: string, list: Project[]): string =>
    list.length ? `<div class="picker-group">${label} (${list.length})</div>${list.map(option).join('')}` : '';
  const html = projects.length ? group('Needs assignment', needs) + group('All assigned', done) : '<div class="picker-empty">No project matches that name.</div>';
  if (html !== pickerHtml) {
    pickerHtml = html;
    $('projectList').innerHTML = html;
  }
}

const pickerOptions = (): HTMLElement[] => [...$('projectList').querySelectorAll<HTMLElement>('[role=option]')];

function setPickerActive(index: number): void {
  const options = pickerOptions();
  pickerActive = options.length ? Math.max(0, Math.min(index, options.length - 1)) : -1;
  options.forEach((o, i) => o.classList.toggle('active', i === pickerActive));
  const active = options[pickerActive];
  if (!active) return;
  const list = $('projectList');
  const headerRoom = 28;
  if (active.offsetTop - headerRoom < list.scrollTop) list.scrollTop = active.offsetTop - headerRoom;
  else if (active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = active.offsetTop + active.offsetHeight - list.clientHeight;
}

function openPicker(): void {
  pickerOpen = true;
  $('projectPanel').hidden = false;
  $('projectButton').setAttribute('aria-expanded', 'true');
  const search = $<HTMLInputElement>('projectSearch');
  search.value = '';
  renderProjectList();
  const options = pickerOptions();
  const selected = options.findIndex((o) => o.dataset.project === ui.projectId);
  const list = $('projectList');
  const target = options[selected];
  list.scrollTop = target ? target.offsetTop - list.clientHeight / 2 : 0;
  setPickerActive(Math.max(selected, 0));
  search.focus();
}

function closePicker(returnFocus: boolean): void {
  if (!pickerOpen) return;
  pickerOpen = false;
  $('projectPanel').hidden = true;
  $('projectButton').setAttribute('aria-expanded', 'false');
  $<HTMLInputElement>('projectSearch').value = '';
  renderProjectSelect();
  if (returnFocus) $('projectButton').focus();
}

function chooseProject(id: string): void {
  ui.autoProject = false;
  ui.projectId = id;
  ui.itemId = null;
  ui.openPlan.clear();
  closePicker(true);
  renderProjectSelect();
  renderItems();
  renderCandidates();
}

function renderItems(): void {
  ensureSelection();
  const wrap = $('itemsWrap');
  const listTop = wrap.querySelector('.items-scroll')?.scrollTop ?? 0;
  const p = board.projects.find((x) => x.id === ui.projectId);
  $('projectFields').innerHTML = p ? `
      <label class="field project-name">Project name<input type="text" data-pfield="name" value="${esc(p.name)}" maxlength="200" title="${esc(p.name)}"></label>
      <label class="field">Project start<input type="text" class="date-input" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" data-pfield="start" value="${esc(p.start)}"></label>
      <label class="field">Project end<input type="text" class="date-input" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" data-pfield="end" value="${esc(p.end)}"></label>` : '';
  $('projectActions').innerHTML = p ? '<button class="btn" id="addItem">Add item</button>' : '';
  if (!p) {
    wrap.innerHTML = '<div class="empty">No active projects. Add one under Overview.</div>';
    return;
  }
  const ps = ISO_DATE.test(p.start) ? toDay(p.start) : null;
  const pe = ISO_DATE.test(p.end) ? toDay(p.end) : null;
  const rows = itemsInProject(board, p.id).map((it) => {
    const r = itemRange(board, it);
    const outside = Boolean(r && ps !== null && pe !== null && (r.s < ps || r.e > pe));
    const flag = outside ? 'title="Outside the project dates"' : '';
    const person = board.members.find((m) => m.id === it.memberId);
    const gone = Boolean(person?.leftOn && toDay(person.leftOn) < todayDay());
    const who = person ? `${person.name}${gone ? ' (left)' : ''}` : null;
    const needed = needsAssignment(board, it);
    const assignButton = needed ? `<button class="btn small primary" data-go-assign="${esc(it.id)}" aria-label="Assign ${esc(it.title)}">Assign</button>` : '';
    return `<tr data-item="${esc(it.id)}" class="${it.id === ui.itemId ? 'sel' : ''}">
      <td><input type="text" data-field="title" value="${esc(it.title)}" aria-label="Item name" maxlength="120"></td>
      <td class="who ${needed ? 'none' : ''}"><div class="who-row"><span class="who-name">${who ? esc(who) : 'Unassigned'}</span>${assignButton}${who ? `<button class="btn small" data-unassign-item="${esc(it.id)}" aria-label="Unassign ${esc(it.title)}">Unassign</button>` : ''}</div></td>
      <td><input type="text" class="date-input${outside ? ' outside' : ''}" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" data-field="start" value="${esc(it.start ?? '')}" aria-label="Start date" ${flag}></td>
      <td><input type="text" class="date-input${outside ? ' outside' : ''}" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" data-field="end" value="${esc(it.end ?? '')}" aria-label="End date" ${flag}></td>
      <td><button class="btn ghost small" data-del-item="${esc(it.id)}" aria-label="Delete ${esc(it.title)}">Delete</button></td>
    </tr>`;
  }).join('');
  wrap.innerHTML = `<div class="scroll items-scroll"><table class="items"><thead><tr><th>Item</th><th>Assigned to</th><th>Start</th><th>End</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="muted">This project has no items yet.</td></tr>'}</tbody></table></div>`;
  const list = wrap.querySelector<HTMLElement>('.items-scroll');
  if (list) {
    list.scrollTop = listTop;
    revealSelectedItem();
  }
}

function revealSelectedItem(): void {
  const list = document.querySelector<HTMLElement>('#itemsWrap .items-scroll');
  const row = list?.querySelector<HTMLElement>('tr.sel');
  if (!list || !row) return;
  const box = list.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const headerRoom = list.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  if (r.top < box.top + headerRoom) list.scrollTop -= box.top + headerRoom - r.top;
  else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom;
}

function overlapList(memberId: string, from: number, to: number, selectedId: string): string {
  const list = activeItemsOf(board, memberId)
    .map((it) => ({ it, r: itemRange(board, it) }))
    .filter((x) => x.r && x.r.s <= to && x.r.e >= from)
    .sort((a, b) => a.r!.s - b.r!.s);
  if (!list.length) return '<span class="muted">No work in this period.</span>';
  return `<ul>${list.map(({ it }) => `<li>${esc(board.projects.find((p) => p.id === it.projectId)?.name)}: ${esc(it.title)} (${rangeText(it)})${it.id === selectedId ? ' <span class="tag">This item</span>' : ''}</li>`).join('')}</ul>`;
}

/** A week's number. Pointing at it lists the items behind it. */
function weekCell(memberId: string, col: WeekColumn, load: number, classes: string): string {
  const names = itemNamesInRange(board, memberId, col.s, col.e);
  const title = names.length ? ` title="${esc(names.join('\n'))}"` : '';
  return `<td class="cell ${classes}"><span data-week="${formatDay(col.s)} to ${formatDay(col.e)}"${title}>${formatLoad(load)}</span></td>`;
}

function monthHeader(columns: WeekColumn[]): string {
  const months: { month: string; year: number; span: number }[] = [];
  for (const c of columns) {
    const last = months[months.length - 1];
    if (last && last.month === c.month && last.year === c.year) last.span++;
    else months.push({ month: c.month, year: c.year, span: 1 });
  }
  return months.map((m, i) => `<th class="month" colspan="${m.span}">${m.month}${m.span >= 2 && (i === 0 || m.month === 'Jan') ? ` ${m.year}` : ''}</th>`).join('');
}

let itemOptionsHtml = '';

/** Only rewrites the list when it changes, so an open dropdown is not disturbed. */
function renderItemSelect(): void {
  const select = $<HTMLSelectElement>('itemSelect');
  const items = itemsInProject(board, ui.projectId);
  const html = items.map((it) => `<option value="${esc(it.id)}">${esc(it.title)}: ${esc(memberName(board, it.memberId) ?? 'Unassigned')}</option>`).join('');
  if (html !== itemOptionsHtml) {
    itemOptionsHtml = html;
    select.innerHTML = html;
  }
  select.disabled = !items.length;
  if (ui.itemId && select.value !== ui.itemId) select.value = ui.itemId;
}

function renderCandidates(): void {
  if (ui.view !== 'assign') return;
  renderItemSelect();
  const wrap = $('candWrap');
  const it = board.items.find((i) => i.id === ui.itemId);
  if (!it) {
    wrap.innerHTML = `<div class="empty">${ui.projectId ? 'This project has no items. Add one under Items.' : 'No active projects. Add one under Overview.'}</div>`;
    return;
  }
  const r = itemRange(board, it);
  const owner = memberName(board, it.memberId);
  const head = `<div class="row spread"><div class="row"><h2>${esc(board.projects.find((p) => p.id === it.projectId)?.name)}: ${esc(it.title)}</h2>${r ? `<span class="muted num">${formatDay(r.s)} to ${formatDay(r.e)}</span>` : ''}</div>${owner ? `<div class="row"><span>Assigned to <strong>${esc(owner)}</strong></span><button class="btn small" data-unassign-item="${esc(it.id)}" aria-label="Unassign ${esc(it.title)}">Unassign</button></div>` : ''}</div>`;
  if (!r) { wrap.innerHTML = `${head}<div class="empty">Enter this item's start and end dates to see load.</div>`; return; }
  if (r.e < r.s) { wrap.innerHTML = `${head}<div class="empty">The end date is before the start date. Fix the dates to see load.</div>`; return; }
  if (!board.members.length) { wrap.innerHTML = `${head}<div class="empty">No team yet. Paste your list under Team &amp; data.</div>`; return; }
  const span = boardSpan(board) ?? r;
  const columns = weeks(span.s, span.e).slice(0, MAX_WEEKS);
  const from = columns[0]!.s;
  const to = columns[columns.length - 1]!.e;
  const inItem = (c: WeekColumn): boolean => c.s <= r.e && c.e >= r.s;
  const firstWeek = columns.findIndex(inItem);
  const lastWeek = columns.length - 1 - [...columns].reverse().findIndex(inItem);
  /** Draws one outline around the item's weeks, from the header to the last row. */
  const frame = (i: number, edge = ''): string => (i < firstWeek || i > lastWeek || firstWeek < 0
    ? ''
    : ` frame${edge}${i === firstWeek ? ' frame-l' : ''}${i === lastWeek ? ' frame-r' : ''}`);
  const rows = candidatesFor(board, it, r);
  // Assign buttons appear only while the item needs someone. To change an owner, unassign first.
  const assigning = needsAssignment(board, it);
  const extraColumns = assigning ? 2 : 1;
  const body = rows.map((x, rowIndex) => {
    const edge = rowIndex === rows.length - 1 ? ' frame-b' : '';
    const current = x.member.id === it.memberId;
    const open = ui.openPlan.has(x.member.id);
    const cells = busiestDays(dailyLoad(board, x.member.id, from, to), from, columns);
    return `<tr class="${current ? 'current' : ''}">
      <td class="name" title="${esc(x.member.name)}"><button class="expander" data-open-plan="${esc(x.member.id)}" aria-expanded="${open}">${esc(x.member.name)}</button>${current ? '<span class="tag owner">Assigned</span>' : ''}${x.inProject ? `<span class="tag">In project</span>` : ''}</td>
      ${assigning ? `<td class="c-act">${current ? '' : `<button class="btn small primary" data-assign="${esc(x.member.id)}">Assign</button>`}</td>` : ''}
      ${cells.map((c, i) => {
        const col = columns[i]!;
        if (isOffWeek(x.member, col, c)) return `<td class="cell off${frame(i, edge)}"><span>–</span></td>`;
        return weekCell(x.member.id, col, c, `${inItem(col) ? heatClass(c) : 'dim'}${frame(i, edge)}`);
      }).join('')}
    </tr>${open ? `<tr class="detail"><td colspan="${columns.length + extraColumns}"><div class="detail-inner">${overlapList(x.member.id, r.s, r.e, it.id)}</div></td></tr>` : ''}`;
  }).join('');
  const previous = wrap.querySelector<HTMLElement>('.plan-grid');
  const position = previous ? { left: previous.scrollLeft, top: previous.scrollTop } : null;
  wrap.innerHTML = `${head}
    <div class="load-scroll plan-grid" tabindex="0" aria-label="Weekly load for the team"><table class="grid weeks plan-weeks${assigning ? '' : ' no-action'}"><thead>
      <tr><th class="name" rowspan="2">Person</th>${assigning ? '<th class="c-act" rowspan="2"></th>' : ''}${monthHeader(columns)}</tr>
      <tr>${columns.map((c, i) => `<th class="num${inItem(c) ? ' in-item' : ''}${frame(i, ' frame-t')}" title="Week of ${formatDay(c.s)}">${c.label}</th>`).join('')}</tr>
    </thead><tbody>${body || `<tr><td colspan="${columns.length + extraColumns}" class="muted">Everyone on the team leaves before this item ends.</td></tr>`}</tbody></table></div>
    <div class="hint">Each number is the most items that person has at once during the week. The outlined weeks are this item's dates, and the others are faded. Load counts item dates, not project dates, and closed projects do not count. Point at a number to see its items.</div>`;
  const scroller = wrap.querySelector<HTMLElement>('.plan-grid')!;
  // Fit the table to the window, so its own scroll bars stay on screen.
  const top = scroller.getBoundingClientRect().top + window.scrollY;
  scroller.style.maxHeight = `${Math.max(300, window.innerHeight - top - 56)}px`;
  if (position) {
    scroller.scrollLeft = position.left;
    scroller.scrollTop = position.top;
  }
  if (ui.planItem !== it.id) {
    ui.planItem = it.id;
    revealItemWeeks(scroller, inItem, columns);
    revealOwnerRow(scroller);
  }
}

/** Brings the owner's row into view if it is scrolled out, and otherwise leaves the table alone. */
function revealOwnerRow(scroller: HTMLElement): void {
  const row = scroller.querySelector<HTMLElement>('tr.current');
  if (!row) return;
  const box = scroller.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const headerBottom = box.top + (scroller.querySelector('thead')?.getBoundingClientRect().height ?? 0);
  const bottom = box.top + scroller.clientHeight;
  if (r.top < headerBottom) scroller.scrollTop -= headerBottom - r.top;
  else if (r.bottom > bottom) scroller.scrollTop += r.bottom - bottom;
  // On a short window the table itself can run past the bottom of the page.
  const onPage = row.getBoundingClientRect();
  if (onPage.bottom > window.innerHeight) window.scrollBy(0, onPage.bottom - window.innerHeight + 8);
}

/** Scrolls sideways only if some of the item's weeks are out of view, so the table stays put when it can. */
function revealItemWeeks(scroller: HTMLElement, inItem: (c: WeekColumn) => boolean, columns: WeekColumn[]): void {
  const heads = scroller.querySelectorAll<HTMLElement>('thead tr:nth-child(2) th');
  const target = heads[columns.findIndex(inItem)];
  const end = heads[columns.length - 1 - [...columns].reverse().findIndex(inItem)];
  const first = heads[0];
  if (!target || !end || !first) return;
  const x = target.offsetLeft - first.offsetLeft;
  const endX = end.offsetLeft - first.offsetLeft + end.offsetWidth;
  const pinned = first.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
  const visible = scroller.clientWidth - pinned;
  if (x < scroller.scrollLeft || endX > scroller.scrollLeft + visible) {
    scroller.scrollLeft = Math.max(0, Math.min(x, Math.max(x - target.offsetWidth, endX - visible)));
  }
}

const MAX_WEEKS = 260;

function renderLoad(): void {
  if (ui.view !== 'load') return;
  const wrap = $('view-load');
  const today = todayDay();
  const team = sortedMembers(board)
    .filter((m) => !m.leftOn || toDay(m.leftOn) >= today)
    .sort((a, b) => Number(Boolean(a.leftOn)) - Number(Boolean(b.leftOn)));
  if (!team.length) { wrap.innerHTML = '<div class="empty">No team yet. Paste your list under Team &amp; data.</div>'; return; }
  const span = boardSpan(board);
  if (!span) { wrap.innerHTML = `<div class="empty">No open projects yet. Add one under Overview to see the timeline.</div>`; return; }

  const everyWeek = weeks(span.s, span.e);
  const columns = everyWeek.slice(0, MAX_WEEKS);
  const from = columns[0]!.s;
  const to = columns[columns.length - 1]!.e;
  const isThisWeek = (c: { s: number; e: number }): boolean => c.s <= today && today <= c.e;
  const weekClass = (c: { s: number; e: number }): string => (isThisWeek(c) ? ' this-week' : '');

  const monthHead = monthHeader(columns);

  const body = team.map((m) => {
    const open = ui.openLoad.has(m.id);
    const lastDay = m.leftOn ? toDay(m.leftOn) : null;
    const cells = busiestDays(dailyLoad(board, m.id, from, to), from, columns);
    const items = activeItemsOf(board, m.id)
      .map((it) => ({ it, r: itemRange(board, it) }))
      .filter((x) => x.r && x.r.e >= today)
      .sort((a, b) => a.r!.s - b.r!.s);
    const list = items.length
      ? `<ul>${items.map(({ it }) => `<li>${esc(board.projects.find((p) => p.id === it.projectId)?.name)}: ${esc(it.title)} (${rangeText(it)})</li>`).join('')}</ul>`
      : '<span class="muted">No current or upcoming work.</span>';
    return `<tr>
      <td class="name"><button class="expander" data-open-load="${esc(m.id)}" aria-expanded="${open}">${esc(m.name)}</button>${lastDay !== null ? `<span class="tag">Leaves ${formatDay(lastDay)}</span>` : ''}</td>
      <td class="num max-load">${formatLoad(Math.max(...cells))}</td>
      ${cells.map((c, i) => {
        const col = columns[i]!;
        return isOffWeek(m, col, c)
          ? `<td class="cell off${weekClass(col)}"><span>–</span></td>`
          : weekCell(m.id, col, c, `${heatClass(c)}${weekClass(col)}`);
      }).join('')}
    </tr>${open ? `<tr class="detail"><td colspan="${columns.length + 2}"><div class="detail-inner">${list}</div></td></tr>` : ''}`;
  }).join('');

  const previous = wrap.querySelector<HTMLElement>('.load-scroll');
  const position = previous ? { left: previous.scrollLeft, top: previous.scrollTop } : null;
  wrap.innerHTML = `<div class="load-scroll" tabindex="0" aria-label="Weekly load for the whole team"><table class="grid weeks"><thead>
      <tr><th class="name" rowspan="2">Person</th><th class="max-load" rowspan="2">Max load</th>${monthHead}</tr>
      <tr>${columns.map((c) => `<th class="num${weekClass(c)}" title="Week of ${formatDay(c.s)}">${c.label}</th>`).join('')}</tr>
    </thead><tbody>${body}</tbody></table></div>
    <div class="hint">Each number is the most items that person has at once during the week. Max load is their highest across the whole timeline. Each column starts on Monday, from the earliest open project to the latest. The outlined column is this week. Point at a number to see its items, or select a name to see all of them.${everyWeek.length > MAX_WEEKS ? ` Showing the first ${MAX_WEEKS} weeks. A project may have a mistyped date.` : ''}</div>`;

  const scroller = wrap.querySelector<HTMLElement>('.load-scroll')!;
  // Max load sticks right after the name column, whose width depends on the names.
  scroller.style.setProperty('--name-w', `${scroller.querySelector<HTMLElement>('th.name')?.offsetWidth ?? 170}px`);
  if (ui.jumpToToday || !position) {
    ui.jumpToToday = false;
    // Measure from the first week, and leave last week in view for context.
    const current = scroller.querySelector<HTMLElement>('tr:nth-child(2) th.this-week');
    const first = scroller.querySelector<HTMLElement>('tr:nth-child(2) th');
    scroller.scrollLeft = current && first ? current.offsetLeft - first.offsetLeft - current.offsetWidth : 0;
  } else {
    scroller.scrollLeft = position.left;
    scroller.scrollTop = position.top;
  }
}

const CLOSING_TAGS = { 'past-end': ['close-past', 'Past end date'], 'this-month': ['close-this', 'Closes this month'], 'next-month': ['close-next', 'Closes next month'] };

/** Every active project, soonest to close first. */
function renderOverview(): void {
  if (ui.view !== 'overview') return;
  const wrap = $('overviewList');
  const today = todayDay();
  const projects = activeProjects(board).sort((x, y) => x.end.localeCompare(y.end) || x.name.localeCompare(y.name));
  const statuses = projects.map((p) => closingStatus(p.end, today));
  const count = (status: string): number => statuses.filter((x) => x === status).length;
  $('overviewCount').textContent = projects.length
    ? `${projects.length} active, ${count('this-month')} closing this month, ${count('next-month')} next month`
    : '';
  if (!projects.length) {
    const brandNew = !board.projects.length && !board.members.length;
    wrap.innerHTML = brandNew
      ? `<div class="welcome">
          <h3>See who has room before you assign the work</h3>
          <p>Split a project into dated items, then compare everyone's load over those dates. Try it with 40 fictional projects, or start with your own team.</p>
          <div class="row">
            <button class="btn primary" id="welcomeExample">Load example data</button>
            <button class="btn" id="welcomeTeam">Add my team</button>
          </div>
        </div>`
      : '<div class="empty"><span>No active projects. Select New project, then enter its dates and how many items to split it into.</span></div>';
    return;
  }
  const rows = projects.map((p, i) => {
    const status = statuses[i];
    const tag = status ? CLOSING_TAGS[status] : null;
    const items = itemsInProject(board, p.id);
    const done = items.filter((it) => !needsAssignment(board, it)).length;
    const extending = ui.extending === p.id;
    return `<tr>
      <td><button class="project-link" data-open-project="${esc(p.id)}">${esc(p.name)}</button></td>
      <td class="num">${fmtIso(p.start)}</td>
      <td class="num">${extending ? `<input type="text" class="date-input" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" id="extendDate" value="${esc(ui.extendDate)}" aria-label="New end date for ${esc(p.name)}">` : fmtIso(p.end)}</td>
      <td>${tag ? `<span class="tag ${tag[0]}">${tag[1]}</span>` : ''}</td>
      <td class="num">${done < items.length ? `<span class="open-count">${done}/${items.length}</span>` : `${done}/${items.length}`}</td>
      <td class="nowrap">${extending
        ? `<button class="btn small primary" id="extendSave">Save</button> <button class="btn small" id="extendCancel">Cancel</button>`
        : `<button class="btn small" data-close-project="${esc(p.id)}">Close project</button> <button class="btn small danger" data-del-project="${esc(p.id)}">Delete project</button> <button class="btn small" data-extend-project="${esc(p.id)}">Extend</button>`}</td>
    </tr>`;
  }).join('');
  wrap.innerHTML = `<div class="scroll"><table class="overview-table"><thead><tr><th>Project</th><th>Start</th><th>End</th><th>Closing</th><th>Assigned</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function weekPanel(title: string, s: number, e: number): string {
  const groups = itemsRunningIn(board, s, e);
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  const rows = groups.flatMap(({ project, items }) => items.map((it, i) => {
    const person = board.members.find((m) => m.id === it.memberId);
    const gone = Boolean(person?.leftOn && toDay(person.leftOn) < todayDay());
    const who = person ? `${person.name}${gone ? ' (left)' : ''}` : 'Unassigned';
    return `<tr>${i === 0 ? `<td class="week-project" rowspan="${items.length}">${esc(project.name)}</td>` : ''}<td title="${esc(rangeText(it))}">${esc(it.title)}</td><td class="who ${needsAssignment(board, it) ? 'none' : ''}">${esc(who)}</td></tr>`;
  })).join('');
  return `<div class="sheet">
    <div class="row spread"><h2>${title}</h2><span class="muted num">${formatDay(s)} to ${formatDay(e)}, ${count} ${count === 1 ? 'item' : 'items'}</span></div>
    ${rows ? `<div class="scroll"><table><thead><tr><th>Project</th><th>Item</th><th>Assigned to</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="muted">No items are scheduled.</div>'}
  </div>`;
}

function renderWeekly(): void {
  if (ui.view !== 'week') return;
  const thisWeek = weeks(todayDay(), todayDay())[0]!;
  $('view-week').innerHTML = weekPanel('This week', thisWeek.s, thisWeek.e) + weekPanel('Next week', thisWeek.s + 7, thisWeek.e + 7);
}

function renderClosed(): void {
  if (ui.view !== 'closed') return;
  const all = closedProjects(board);
  const list = $('closedList');
  if (!all.length) { list.innerHTML = '<div class="empty">No closed projects yet. Select Close project under Overview.</div>'; return; }
  const q = $<HTMLInputElement>('closedFilter').value.trim().toLowerCase();
  const shown = all.filter((p) => p.name.toLowerCase().includes(q));
  const body = shown.map((p) => {
    const items = itemsInProject(board, p.id);
    const open = ui.openClosed.has(p.id);
    const detail = items.length
      ? `<ul>${items.map((it) => { const text = rangeText(it); return `<li>${esc(it.title)}: ${esc(memberName(board, it.memberId) ?? 'Unassigned')}${text ? ` (${text})` : ''}</li>`; }).join('')}</ul>`
      : '<span class="muted">This project has no items.</span>';
    return `<tr>
      <td><button class="expander" data-open-closed="${esc(p.id)}" aria-expanded="${open}">${esc(p.name)}</button></td>
      <td class="num">${fmtIso(p.start)} to ${fmtIso(p.end)}</td>
      <td class="num">${fmtIso(p.closedAt)}</td>
      <td class="num">${items.length}</td>
      <td class="nowrap"><button class="btn small" data-reopen="${esc(p.id)}">Reopen</button> <button class="btn ghost small danger" data-del-closed="${esc(p.id)}">Delete</button></td>
    </tr>${open ? `<tr class="detail"><td colspan="5">${detail}</td></tr>` : ''}`;
  }).join('');
  list.innerHTML = `<div class="scroll"><table><thead><tr><th>Project (${shown.length} of ${all.length})</th><th>Project dates</th><th>Closed on</th><th>Items</th><th></th></tr></thead><tbody>${body || '<tr><td colspan="5" class="muted">No closed project matches that name.</td></tr>'}</tbody></table></div>`;
}

function leavingPreview(memberId: string, lastDay: string): string {
  if (!isCompleteDate(lastDay)) return 'Enter their last working day, like 2026-12-28.';
  const n = itemsToReassign(board, memberId, lastDay).length;
  return n ? `${n} ${n === 1 ? 'item' : 'items'} will need someone new.` : 'No items need someone new.';
}

function renderMembers(): void {
  const all = sortedMembers(board);
  const current = all.filter((m) => !m.leftOn);
  const former = all.filter((m) => m.leftOn);
  const today = todayDay();
  const row = (m: Member): string => (ui.leaving === m.id
    ? `<div class="row leaving">
        <strong>${esc(m.name)}</strong>
        <label class="field">Last working day<input type="text" class="date-input" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" id="leavingDate" value="${esc(ui.leavingDate)}"></label>
        <span class="hint" id="leavingPreview">${esc(leavingPreview(m.id, ui.leavingDate))}</span>
        <button class="btn primary small" id="leavingConfirm">Confirm</button>
        <button class="btn small" id="leavingCancel">Cancel</button>
      </div>`
    : `<div class="row"><input type="text" data-member="${esc(m.id)}" value="${esc(m.name)}" aria-label="Person name" maxlength="60"><label class="joined">Joined<input type="text" class="date-input" inputmode="numeric" maxlength="10" placeholder="YYYY-MM-DD" autocomplete="off" data-joined="${esc(m.id)}" value="${esc(m.joinedOn ?? '')}" aria-label="${esc(m.name)} joined on"></label><button class="btn small" data-leave="${esc(m.id)}" aria-label="${esc(m.name)} is leaving">Leaving</button><button class="btn ghost small danger" data-del-member="${esc(m.id)}" aria-label="Delete ${esc(m.name)}">Delete</button></div>`);
  const formerRow = (m: Member): string => `<div class="row"><span class="former-name">${esc(m.name)}</span><span class="hint">${toDay(m.leftOn ?? '') < today ? 'Left' : 'Leaves'} ${fmtIso(m.leftOn)}</span><button class="btn small" data-bring-back="${esc(m.id)}" aria-label="Bring back ${esc(m.name)}">Bring back</button></div>`;
  $('memberList').innerHTML = `<div class="members">${current.map(row).join('') || '<div class="muted">No team yet.</div>'}</div>${former.length
    ? `<h3 class="sub">Leaving and former team members (${former.length})</h3><div class="members">${former.map(formerRow).join('')}</div>`
    : ''}`;
}

/* ---------- changes to the board ---------- */

const updateItem = (id: string, patch: Partial<Item>): void => {
  board.items = board.items.map((i) => (i.id === id ? { ...i, ...patch } : i));
  save();
};
const updateMember = (id: string, patch: Partial<Member>): void => {
  board.members = board.members.map((m) => (m.id === id ? { ...m, ...patch } : m));
  save();
};
const updateProject = (id: string, patch: Partial<Project>): void => {
  board.projects = board.projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
  save();
};
const deleteProject = (id: string): void => {
  board.items = board.items.filter((i) => i.projectId !== id);
  board.projects = board.projects.filter((p) => p.id !== id);
  save();
};

function selectItem(id: string): void {
  if (ui.itemId === id) return;
  ui.itemId = id;
  document.querySelectorAll<HTMLElement>('#itemsWrap tr[data-item]').forEach((tr) => tr.classList.toggle('sel', tr.dataset.item === id));
  ui.openPlan.clear();
  renderCandidates();
  revealSelectedItem();
}

function assign(memberId: string): void {
  const it = board.items.find((i) => i.id === ui.itemId);
  if (!it) return;
  ui.autoProject = false;
  const previous = it.memberId ?? null;
  const wasNeeded = needsAssignment(board, it);
  updateItem(it.id, { memberId });
  if (wasNeeded) {
    // Move on to the next unassigned item, so a project can be staffed in one pass.
    const items = itemsInProject(board, it.projectId);
    const at = items.findIndex((x) => x.id === it.id);
    const next = items.slice(at + 1).find((x) => needsAssignment(board, x)) ?? items.find((x) => needsAssignment(board, x));
    if (next) {
      ui.itemId = next.id;
      ui.openPlan.clear();
    }
  }
  toast(`Assigned ${it.title} to ${memberName(board, memberId)}`, () => {
    updateItem(it.id, { memberId: previous });
    ui.itemId = it.id;
    changed();
  });
}

function replaceBoard(next: Board, verb: string): void {
  board = next;
  ui.autoProject = true;
  ui.projectId = null;
  ui.itemId = null;
  ui.openPlan.clear();
  ui.openLoad.clear();
  ui.openClosed.clear();
  save();
  toast(`${verb}: ${next.members.length} people, ${next.projects.length} projects and ${next.items.length} items.`);
}

function importText(text: string): void {
  try {
    replaceBoard(parseBackup(text), 'Imported');
    $<HTMLTextAreaElement>('importJson').value = '';
  } catch (err) {
    toast((err as Error).message);
  }
}

async function loadExample(): Promise<void> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}example-40.json`);
    if (!res.ok) throw new Error();
    const example = parseBackup(await res.text());
    replaceBoard(shiftDates(example, todayDay() - toDay(EXAMPLE_ANCHOR)), 'Loaded example data');
  } catch {
    toast('Could not read the example file.');
  }
}

function downloadBackup(): void {
  const url = URL.createObjectURL(new Blob([toBackupText(board)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `staffing-board-backup-${formatDay(todayDay())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showView(view: string): void {
  closeDatePicker();
  ui.view = view;
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  for (const v of ['overview', 'plan', 'assign', 'load', 'week', 'closed', 'data']) $(`view-${v}`).hidden = v !== view;
  ui.jumpToToday = view === 'load';
  // Both tabs share the one project picker, so it moves to whichever is showing.
  if (view === 'plan' || view === 'assign') $(`${view}PickerSlot`).append($('projectPicker'));
  if (view === 'plan') revealSelectedItem();
  if (view === 'assign') {
    ui.planItem = null;
    renderCandidates();
  }
  renderOverview();
  renderLoad();
  renderWeekly();
  renderClosed();
}

/* ---------- events ---------- */

const toggle = (set: Set<string>, id: string): void => { if (!set.delete(id)) set.add(id); };

function onClick(e: MouseEvent): void {
  const target = e.target as HTMLElement;
  if (pickerOpen && !target.closest('#projectPicker')) closePicker(false);
  const t = target.closest<HTMLElement>('button,tr[data-item]');
  if (!t) return;
  const d = t.dataset;
  if (t.id === 'projectButton') return pickerOpen ? closePicker(true) : openPicker();
  if (d.project) return chooseProject(d.project);
  if (d.view) return showView(d.view);
  if (t.id === 'toggleNew') {
    const f = $('newProject');
    f.hidden = !f.hidden;
    if (!f.hidden) $('npName').focus();
    return;
  }
  if (t.id === 'welcomeExample') { void loadExample(); return; }
  if (t.id === 'welcomeTeam') { showView('data'); $('memberNames').focus(); return; }
  if (d.unassignItem) {
    const it = board.items.find((i) => i.id === d.unassignItem);
    if (!it) return;
    const previous = it.memberId ?? null;
    const name = memberName(board, previous);
    ui.itemId = it.id;
    ui.autoProject = false;
    ui.openPlan.clear();
    updateItem(it.id, { memberId: null });
    return toast(`Unassigned ${it.title} from ${name}`, () => updateItem(it.id, { memberId: previous }));
  }
  if (d.assign) return assign(d.assign);
  if (d.goAssign) {
    ui.autoProject = false;
    ui.itemId = d.goAssign;
    document.querySelectorAll<HTMLElement>('#itemsWrap tr[data-item]').forEach((tr) => tr.classList.toggle('sel', tr.dataset.item === d.goAssign));
    return showView('assign');
  }
  if (d.openPlan) { toggle(ui.openPlan, d.openPlan); return renderCandidates(); }
  if (d.openLoad) { toggle(ui.openLoad, d.openLoad); return renderLoad(); }
  if (d.openClosed) { toggle(ui.openClosed, d.openClosed); return renderClosed(); }
  if (d.delItem) {
    const id = d.delItem;
    return confirmClick(t, 'Confirm', () => { board.items = board.items.filter((i) => i.id !== id); save(); });
  }
  if (t.id === 'addItem') {
    const p = board.projects.find((x) => x.id === ui.projectId);
    if (!p) return;
    const no = Math.floor(itemsInProject(board, p.id).reduce((m, i) => Math.max(m, i.no ?? 0), 0)) + 1;
    const id = newId('i');
    board.items = [...board.items, { id, projectId: p.id, no, title: `Item ${no}`, start: p.start, end: p.end, memberId: null }];
    ui.itemId = id;
    return save();
  }
  if (d.extendProject) {
    ui.extending = d.extendProject;
    ui.extendDate = board.projects.find((x) => x.id === d.extendProject)?.end ?? '';
    renderOverview();
    $('extendDate').focus();
    return;
  }
  if (t.id === 'extendCancel') {
    closeDatePicker();
    ui.extending = null;
    return renderOverview();
  }
  if (t.id === 'extendSave') return saveExtension();
  if (d.openProject) {
    chooseProject(d.openProject);
    return showView('plan');
  }
  if (d.closeProject) {
    const p = board.projects.find((x) => x.id === d.closeProject);
    if (!p) return;
    const left = itemsInProject(board, p.id).filter((i) => needsAssignment(board, i)).length;
    return confirmClick(t, left ? `Close with ${left} unassigned` : 'Confirm close', () => {
      updateProject(p.id, { closedAt: formatDay(todayDay()) });
      if (ui.projectId === p.id) {
        ui.projectId = null;
        ui.itemId = null;
        ui.openPlan.clear();
      }
      toast(`Closed ${p.name}. Its items no longer count toward load.`, () => {
        updateProject(p.id, { closedAt: null });
        ui.autoProject = false;
        ui.projectId = p.id;
        ui.itemId = null;
        changed();
      });
    });
  }
  if (d.reopen) {
    const id = d.reopen;
    updateProject(id, { closedAt: null });
    return toast(`Reopened ${board.projects.find((x) => x.id === id)?.name}. Its items count toward load again.`);
  }
  if (d.delClosed) { const id = d.delClosed; return confirmClick(t, 'Select again to delete permanently', () => deleteProject(id)); }
  if (d.delProject) {
    const id = d.delProject;
    return confirmClick(t, 'Delete with its items', () => {
      if (ui.projectId === id) ui.projectId = null;
      deleteProject(id);
    });
  }
  if (d.delMember) {
    const id = d.delMember;
    return confirmClick(t, 'Confirm', () => {
      board.items = board.items.map((i) => (i.memberId === id ? { ...i, memberId: null } : i));
      board.members = board.members.filter((m) => m.id !== id);
      save();
    });
  }
  if (d.leave) {
    ui.leaving = d.leave;
    ui.leavingDate = formatDay(todayDay());
    renderMembers();
    $('leavingDate').focus();
    return;
  }
  if (t.id === 'leavingCancel') {
    ui.leaving = null;
    return renderMembers();
  }
  if (t.id === 'leavingConfirm') {
    const id = ui.leaving;
    const person = board.members.find((m) => m.id === id);
    if (!person || !isCompleteDate(ui.leavingDate)) return toast('Enter their last working day, like 2026-12-28.');
    // The date field may still have focus, and a focused list waits to update.
    (document.activeElement as HTMLElement | null)?.blur();
    const before = board.items;
    const count = itemsToReassign(board, person.id, ui.leavingDate).length;
    board = markLeft(board, person.id, ui.leavingDate, () => newId('i'));
    const after = board.items;
    ui.leaving = null;
    ui.autoProject = true;
    ui.itemId = null;
    save();
    toast(`${person.name} is marked as leaving. ${count ? `${count} ${count === 1 ? 'item needs' : 'items need'} someone new, listed under Needs assignment.` : 'No items need someone new.'}`, () => {
      board.items = revertItems(board.items, before, after);
      board.members = board.members.map((m) => (m.id === person.id ? { ...m, leftOn: person.leftOn ?? null } : m));
      save();
    });
    return;
  }
  if (d.bringBack) {
    const id = d.bringBack;
    board.members = board.members.map((m) => (m.id === id ? { ...m, leftOn: null } : m));
    save();
    return toast(`${memberName(board, id)} is back on the team. Work already handed over stays with its new owners.`);
  }
  if (t.id === 'saveJson') return downloadBackup();
  if (t.id === 'copyJson') {
    const text = toBackupText(board);
    navigator.clipboard.writeText(text).then(() => toast('Backup copied.')).catch(() => {
      const area = $<HTMLTextAreaElement>('importJson');
      area.value = text;
      area.select();
      toast('Your browser blocked copying. The backup is in the import box, so copy it from there.');
    });
    return;
  }
  if (t.id === 'doImport') return confirmClick(t, 'Select again to replace all data', () => importText($<HTMLTextAreaElement>('importJson').value));
  if (t.id === 'loadExample') return confirmClick(t, 'Select again to replace all data', () => { void loadExample(); });
  if (t.id === 'clearAll') return confirmClick(t, 'Select again to erase all data', () => { replaceBoard(emptyBoard(), 'Cleared all data'); });
  if (t.matches('tr[data-item]') && d.item) selectItem(d.item);
}

function onChange(e: Event): void {
  const el = e.target as HTMLInputElement;
  const d = el.dataset;
  if (el.id === 'leavingDate') {
    ui.leavingDate = el.value;
    if (ui.leaving) $('leavingPreview').textContent = leavingPreview(ui.leaving, el.value);
    return;
  }
  if (el.id === 'extendDate') {
    ui.extendDate = el.value;
    return;
  }
  if (el.id === 'itemSelect') {
    ui.autoProject = false;
    return selectItem(el.value);
  }
  if (el.id === 'importFile') {
    const file = el.files?.[0];
    el.value = '';
    if (file) file.text().then((text) => { $<HTMLTextAreaElement>('importJson').value = text; toast(`Read ${file.name}. Select Import to replace all data.`); });
    return;
  }
  if (d.field) {
    const id = el.closest<HTMLElement>('tr')?.dataset.item;
    const it = board.items.find((i) => i.id === id);
    if (!it || !id) return;
    const value = el.value.trim();
    if (d.field === 'title') {
      if (!value) { el.value = it.title; return toast('Item name cannot be empty.'); }
      return updateItem(id, { title: value });
    }
    if (d.field === 'start' || d.field === 'end') {
      // Date fields report every keystroke, so 12 arrives as 1 first. Judge it when the field is left.
      if (isCompleteDate(value) && validRange(d.field === 'start' ? value : it.start, d.field === 'end' ? value : it.end)) {
        updateItem(id, { [d.field]: value });
      }
    }
    return;
  }
  if (d.pfield) {
    const p = board.projects.find((x) => x.id === ui.projectId);
    const f = d.pfield as 'name' | 'start' | 'end';
    if (!p) return;
    const v = el.value.trim();
    if (f !== 'name') {
      if (isCompleteDate(v) && validRange(f === 'start' ? v : p.start, f === 'end' ? v : p.end)) updateProject(p.id, { [f]: v });
      return;
    }
    if (!v) { el.value = p.name; return toast('Project name cannot be empty.'); }
    return updateProject(p.id, { name: v });
  }
  if (d.member) {
    const m = board.members.find((x) => x.id === d.member);
    const v = el.value.trim();
    if (!m) return;
    if (!v) { el.value = m.name; return; }
    board.members = board.members.map((x) => (x.id === m.id ? { ...x, name: v } : x));
    save();
    return;
  }
  if (d.joined) {
    const v = el.value.trim();
    if (isCompleteDate(v)) updateMember(d.joined, { joinedOn: v });
  }
}

/** Settles a date field once it is left: anything that was not saved while typing goes back. */
function onDateFieldLeft(el: HTMLInputElement): void {
  const d = el.dataset;
  if (d.field === 'start' || d.field === 'end') {
    const id = el.closest<HTMLElement>('tr')?.dataset.item;
    const it = board.items.find((i) => i.id === id);
    if (!it || !id || el.value === (it[d.field] ?? '')) return;
    if (el.value === '') return updateItem(id, { [d.field]: null });
    if (!isCompleteDate(el.value)) { el.value = it[d.field] ?? ''; return toast('Enter a date like 2026-12-28.'); }
    el.value = it[d.field] ?? '';
    return toast('The end date cannot be before the start date.');
  }
  if (d.pfield === 'start' || d.pfield === 'end') {
    const p = board.projects.find((x) => x.id === ui.projectId);
    if (!p || el.value === p[d.pfield]) return;
    const message = isCompleteDate(el.value) ? 'The end date cannot be before the start date.' : 'Enter a date like 2026-12-28.';
    el.value = p[d.pfield];
    return toast(message);
  }
  if (d.joined) {
    const m = board.members.find((x) => x.id === d.joined);
    if (!m || el.value === (m.joinedOn ?? '')) return;
    if (el.value === '') return updateMember(m.id, { joinedOn: null });
    el.value = m.joinedOn ?? '';
    return toast('Enter a date like 2026-12-28.');
  }
}

/** Moves a project's end date later, with the items that ended on the old date. */
function saveExtension(): void {
  const p = board.projects.find((x) => x.id === ui.extending);
  if (!p) return;
  const end = normalizeDate($<HTMLInputElement>('extendDate').value) ?? '';
  if (!isCompleteDate(end)) return toast('Enter a date like 2026-12-28.');
  if (toDay(end) <= toDay(p.end)) return toast(`Enter a date after the current end, ${p.end}.`);
  const previous = p.end;
  const itemsBefore = itemsInProject(board, p.id);
  const moved = itemsBefore.filter((i) => i.end === previous).length;
  const openBefore = itemsBefore.filter((i) => needsAssignment(board, i)).length;
  closeDatePicker();
  ui.extending = null;
  board = extendProject(board, p.id, end, () => newId('i'));
  save();
  renderOverview();
  const itemsAfter = itemsInProject(board, p.id);
  const open = itemsAfter.filter((i) => needsAssignment(board, i)).length - openBefore;
  const movedText = moved ? `, with ${moved} ${moved === 1 ? 'item' : 'items'}` : '';
  const openText = open > 0 ? ` ${open} ${open === 1 ? 'item needs' : 'items need'} someone new because the owner leaves first.` : '';
  toast(`Extended ${p.name} to ${end}${movedText}.${openText}`, () => {
    board.items = revertItems(board.items, itemsBefore, itemsAfter);
    updateProject(p.id, { end: previous });
  });
}

function onCreateProject(e: Event): void {
  e.preventDefault();
  const name = $<HTMLInputElement>('npName').value.trim();
  const start = normalizeDate($<HTMLInputElement>('npStart').value) ?? '';
  const end = normalizeDate($<HTMLInputElement>('npEnd').value) ?? '';
  const count = Number($<HTMLInputElement>('npCount').value);
  if (!name || !isCompleteDate(start) || !isCompleteDate(end) || !(count >= 1 && count <= 200)) return toast('Enter a project name, dates and number of items.');
  if (!validRange(start, end)) return toast('The end date cannot be before the start date.');
  const projectId = newId('p');
  board.projects = [...board.projects, { id: projectId, name, start, end }];
  const items: Item[] = Array.from({ length: count }, (_, i) => ({ id: newId('i'), projectId, no: i + 1, title: `Item ${i + 1}`, start, end, memberId: null }));
  board.items = [...board.items, ...items];
  ui.autoProject = false;
  ui.projectId = projectId;
  ui.itemId = null;
  const form = e.target as HTMLFormElement;
  form.reset();
  form.hidden = true;
  save();
  showView('plan');
  toast(`Created ${name} with ${count} items. Adjust item dates, then assign each one under Assign.`);
}

function onAddMembers(e: Event): void {
  e.preventDefault();
  const area = $<HTMLTextAreaElement>('memberNames');
  const names = area.value.split(/\r?\n|,|，|、/).map((s) => s.trim()).filter(Boolean);
  if (!names.length) return;
  const base = board.members.reduce((m, x) => Math.max(m, x.order ?? 0), 0);
  board.members = [...board.members, ...names.map((name, i) => ({ id: newId('m'), name: name.slice(0, 60), order: base + i + 1 }))];
  area.value = '';
  save();
  toast(`Added ${names.length} ${names.length === 1 ? 'person' : 'people'}.`);
}

export function startApp(): void {
  load();
  startDatePicker((el) => { if (el.matches('[data-field],[data-pfield],[data-joined]')) onDateFieldLeft(el); });
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('focusin', (e) => {
    const tr = (e.target as HTMLElement).closest?.<HTMLElement>('tr[data-item]');
    if (tr?.dataset.item) selectItem(tr.dataset.item);
  });
  document.addEventListener('focusout', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.matches?.('input.date-input')) onDateFieldLeft(el);
  });
  document.addEventListener('focusout', () => setTimeout(() => {
    if (pendingRender && !typingIn('itemsWrap') && !typingIn('projectFields') && !typingIn('memberList')) {
      pendingRender = false;
      renderItems();
      renderMembers();
    }
  }, 0));
  // Keep a second tab from overwriting newer changes with its stale copy.
  window.addEventListener('resize', changed);
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) { load(); changed(); }
  });
  $('closedFilter').addEventListener('input', renderClosed);
  $('newProject').addEventListener('submit', onCreateProject);
  $('addMembers').addEventListener('submit', onAddMembers);
  $('projectButton').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openPicker();
    }
  });
  $('projectSearch').addEventListener('input', () => {
    renderProjectList();
    $('projectList').scrollTop = 0;
    setPickerActive(0);
  });
  $('projectSearch').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPickerActive(pickerActive + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const id = pickerOptions()[pickerActive]?.dataset.project;
      if (id) chooseProject(id);
    } else if (e.key === 'Escape') {
      closePicker(true);
    } else if (e.key === 'Tab') {
      closePicker(false);
    }
  });
  renderAll();
}
