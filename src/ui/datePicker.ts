import { formatDay, MONTHS, normalizeDate, toDay, todayDay } from '../core/dates';

/**
 * Date fields are plain text with our own calendar. A native date input takes its
 * language and format from the browser, and a page cannot change that.
 */

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const SELECTOR = 'input.date-input';

let popup: HTMLElement;
let target: HTMLInputElement | null = null;
let shownYear = 2000;
let shownMonth = 0;
let afterPick: (el: HTMLInputElement) => void = () => {};

const dayIso = (year: number, month: number, day: number): string => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

function render(focusIso?: string): void {
  const selected = target ? normalizeDate(target.value) : null;
  const today = formatDay(todayDay());
  const first = new Date(Date.UTC(shownYear, shownMonth, 1));
  const blanks = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(shownYear, shownMonth + 1, 0)).getUTCDate();
  const cells = Array.from({ length: blanks }, () => '<span></span>');
  for (let d = 1; d <= days; d++) {
    const iso = dayIso(shownYear, shownMonth, d);
    const classes = `${iso === selected ? ' selected' : ''}${iso === today ? ' today' : ''}`;
    cells.push(`<button type="button" tabindex="-1" class="cal-day${classes}" data-day="${iso}" aria-label="${iso}">${d}</button>`);
  }
  popup.innerHTML = `<div class="cal-head">
      <button type="button" tabindex="-1" class="cal-nav" data-cal="prev" aria-label="Previous month">‹</button>
      <strong>${MONTHS[shownMonth]} ${shownYear}</strong>
      <button type="button" tabindex="-1" class="cal-nav" data-cal="next" aria-label="Next month">›</button>
    </div>
    <div class="cal-grid">${WEEKDAYS.map((w) => `<span class="cal-week">${w}</span>`).join('')}${cells.join('')}</div>
    <button type="button" tabindex="-1" class="cal-today" data-day="${today}">Today</button>`;
  if (focusIso) popup.querySelector<HTMLElement>(`[data-day="${focusIso}"]:not(.cal-today)`)?.focus();
}

function place(el: HTMLElement): void {
  const box = el.getBoundingClientRect();
  const size = popup.getBoundingClientRect();
  const fitsBelow = box.bottom + 4 + size.height <= window.innerHeight;
  popup.style.top = `${fitsBelow ? box.bottom + 4 : Math.max(4, box.top - size.height - 4)}px`;
  popup.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - size.width - 4))}px`;
}

function open(el: HTMLInputElement): void {
  target = el;
  const value = normalizeDate(el.value);
  const shown = value ? new Date(`${value}T00:00:00Z`) : new Date(todayDay() * 864e5);
  shownYear = shown.getUTCFullYear();
  shownMonth = shown.getUTCMonth();
  render();
  popup.hidden = false;
  place(el);
}

/** While the calendar is open, its field must not be rebuilt underneath it. */
export const isDatePickerOpen = (): boolean => Boolean(popup && !popup.hidden);

export function closeDatePicker(): void {
  if (popup) popup.hidden = true;
  target = null;
}

function move(months: number, focusIso?: string): void {
  const next = new Date(Date.UTC(shownYear, shownMonth + months, 1));
  shownYear = next.getUTCFullYear();
  shownMonth = next.getUTCMonth();
  render(focusIso);
}

function pick(iso: string): void {
  const el = target;
  if (!el) return;
  el.value = iso;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  afterPick(el);
  closeDatePicker();
  el.focus();
}

/** Adds the hyphens while someone types digits, without fighting edits in the middle. */
function autoFormat(el: HTMLInputElement, e: InputEvent): void {
  if (e.inputType?.startsWith('delete') || el.selectionStart !== el.value.length) return;
  let v = el.value.replace(/[/.\s]/g, '-');
  if (/^\d{5,8}$/.test(v) || /^\d{4}-\d{3,}$/.test(v)) {
    const digits = v.replace(/\D/g, '');
    v = `${digits.slice(0, 4)}-${digits.slice(4, 6)}${digits.length > 6 ? `-${digits.slice(6, 8)}` : ''}`;
  }
  el.value = v;
}

export function startDatePicker(onPicked: (el: HTMLInputElement) => void): void {
  afterPick = onPicked;
  popup = document.createElement('div');
  popup.id = 'datePopup';
  popup.className = 'cal';
  popup.hidden = true;
  document.body.append(popup);

  // Keep focus in the field while the calendar is used with a mouse.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  popup.addEventListener('click', (e) => {
    // Rendering replaces the clicked button, so nothing further up can tell it came from here.
    e.stopPropagation();
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.cal) move(b.dataset.cal === 'next' ? 1 : -1);
    else if (b.dataset.day) pick(b.dataset.day);
  });
  popup.addEventListener('keydown', (e) => {
    const current = (e.target as HTMLElement).dataset.day;
    if (e.key === 'Escape') {
      const el = target;
      closeDatePicker();
      el?.focus();
      return;
    }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step || !current) return;
    e.preventDefault();
    const next = formatDay(toDay(current) + step);
    const [y, m] = next.split('-').map(Number) as [number, number];
    if (y === shownYear && m - 1 === shownMonth) popup.querySelector<HTMLElement>(`[data-day="${next}"]:not(.cal-today)`)?.focus();
    else move((y - shownYear) * 12 + (m - 1 - shownMonth), next);
  });

  document.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.matches?.(SELECTOR)) {
      if (target !== el) open(el as HTMLInputElement);
    } else if (!popup.hidden && !el.closest?.('#datePopup')) {
      closeDatePicker();
    }
  });
  document.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.matches?.(SELECTOR)) return;
    autoFormat(el, e as InputEvent);
    if (target === el) {
      const value = normalizeDate(el.value);
      if (value) {
        const d = new Date(`${value}T00:00:00Z`);
        shownYear = d.getUTCFullYear();
        shownMonth = d.getUTCMonth();
      }
      render();
    }
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.matches?.(SELECTOR)) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      open(el);
      const value = normalizeDate(el.value) ?? formatDay(todayDay());
      popup.querySelector<HTMLElement>(`[data-day="${value}"]:not(.cal-today)`)?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      closeDatePicker();
    } else if (e.key === 'Enter' && !el.form) {
      closeDatePicker();
      el.blur();
    }
  });
  // Tidy what was typed before anything reads it.
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.matches?.(SELECTOR)) return;
    const value = normalizeDate(el.value);
    if (value) el.value = value;
  }, true);
  document.addEventListener('scroll', (e) => {
    if (!popup.hidden && !(e.target as HTMLElement).closest?.('#datePopup')) closeDatePicker();
  }, true);
  window.addEventListener('resize', closeDatePicker);
}
