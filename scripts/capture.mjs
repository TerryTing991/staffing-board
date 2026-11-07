// Rebuilds the README screenshots and GIF from the production build, using only fictional data.
// Also fails if the page contacts any other host. Needs Google Chrome and ffmpeg. Run `npm run build` first.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4179, strictPort: true } });
const url = 'http://localhost:4179/';
const browser = await chromium.launch({ channel: 'chrome' });
const problems = [];

const openPage = async (options) => {
  const context = await browser.newContext({ deviceScaleFactor: 2, colorScheme: 'light', ...options });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-11-06T09:00:00'));
  page.on('request', (r) => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) problems.push(`external request: ${r.url()}`); });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
  return page;
};

const newProject = async (page, end) => {
  await page.click('#toggleNew');
  await page.fill('#npName', 'Website relaunch');
  await page.fill('#npStart', '2027-02-01');
  await page.fill('#npEnd', end);
  await page.fill('#npCount', '4');
};

/* ---------- screenshots ---------- */

{
  const page = await openPage({ viewport: { width: 1440, height: 860 } });
  await page.goto(url);
  await page.click('#welcomeExample');
  await page.waitForSelector('#overviewList table');
  await newProject(page, '2027-06-30');
  await page.click('#newProject button[type=submit]');
  await page.waitForFunction(() => document.querySelector('#projectButton')?.textContent?.includes('Website relaunch'));
  await page.click('[data-view=assign]');
  await page.waitForFunction(() => document.querySelector('#candWrap h2')?.textContent?.includes('Website relaunch'));
  await page.waitForTimeout(7500);
  await page.screenshot({ path: 'docs/images/plan.png' });
  await page.click('[data-view=data]');
  await page.click('#loadExample');
  await page.click('#loadExample');
  await page.waitForTimeout(100);
  await page.click('[data-view=load]');
  await page.waitForSelector('#view-load .grid');
  await page.waitForTimeout(7500);
  await page.screenshot({ path: 'docs/images/team-load.png' });
  await page.context().close();
}

/* ---------- animated demo: captions above real screens ---------- */

const WIDTH = 980;
const CAPTION = 76;
const SCREEN = 640;
const GUTTER = 16;
const page = await openPage({ viewport: { width: WIDTH + GUTTER * 2, height: SCREEN } });
const composerContext = await browser.newContext({ viewport: { width: WIDTH, height: CAPTION + SCREEN }, colorScheme: 'light' });
const composer = await composerContext.newPage();

const frames = mkdtempSync(join(tmpdir(), 'staffing-frames-'));
const list = [];
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const addFrame = async (content, seconds) => {
  await composer.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;width:${WIDTH}px;height:${CAPTION + SCREEN}px;overflow:hidden;position:relative;background:#e9eeec;font-family:${FONT}">${content}</body>`, { waitUntil: 'load' });
  const file = join(frames, `f${list.length}.png`);
  await composer.screenshot({ path: file });
  list.push(`file '${file}'\nduration ${seconds}`);
};

/** A full-frame title on the brand color. */
const card = (title, line, seconds) => addFrame(`<div style="position:absolute;inset:0;background:#0b5f58;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 70px">
  <div style="font-size:50px;font-weight:700;line-height:1.15">${esc(title).replace('\n', '<br>')}</div>
  <div style="font-size:24px;margin-top:22px;line-height:1.4;color:#d5e8e4">${esc(line)}</div></div>`, seconds);

/** Outlines to draw on the screen, as boxes in page coordinates. */
const boxes = (selector, limit = 99) => page.evaluate(([s, n]) => [...document.querySelectorAll(s)].slice(0, n).map((el) => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}), [selector, limit]);

/** One step: the live page below a caption, with anything worth pointing at outlined. */
const scene = async (caption, seconds, rings = []) => {
  await page.waitForTimeout(120);
  const shot = await page.screenshot({ type: 'png' });
  const image = `data:image/png;base64,${shot.toString('base64')}`;
  const outlines = rings.map((r) => `<div style="position:absolute;left:${r.x - GUTTER - 5}px;top:${r.y + CAPTION - 4}px;width:${r.w + 10}px;height:${r.h + 8}px;border:3px solid #e8590c;border-radius:7px;box-sizing:border-box"></div>`).join('');
  await addFrame(`<div style="height:${CAPTION}px;background:#0b5f58;color:#fff;display:flex;align-items:center;justify-content:center;font-size:27px;font-weight:600;padding:0 24px;text-align:center">${esc(caption)}</div>
    <img src="${image}" style="position:absolute;left:${-GUTTER}px;top:${CAPTION}px;width:${WIDTH + GUTTER * 2}px;height:${SCREEN}px">${outlines}`, seconds);
};

await page.goto(url);
await card('A new project lands.\nWho has room?', 'See your whole team\'s load before you assign the work.', 2.8);

await page.click('#welcomeExample');
await page.waitForSelector('#overviewList table');
await page.evaluate(() => { document.getElementById('toast').style.visibility = 'hidden'; });
await scene('Every project in one place, with what closes soon marked', 3, await boxes('#overviewList .tag.close-this, #overviewList .tag.close-next'));
const unfinished = await boxes('#overviewList .open-count', 2);
await scene('Red means someone is still needed', 2.2, unfinished);

await newProject(page, '2027-05-14');
await scene('Split a new project into dated items', 2.4, await boxes('#newProject'));
await page.click('#newProject button[type=submit]');
await page.waitForFunction(() => document.querySelector('#projectButton')?.textContent?.includes('Website relaunch'));
await scene('Adjust each item\'s dates, then assign it', 2.2, await boxes('#itemsWrap [data-go-assign]', 1));

await page.click('#itemsWrap [data-go-assign]');
await page.waitForFunction(() => document.querySelector('#candWrap h2')?.textContent?.endsWith('Item 1'));
await scene('Compare everyone\'s load during exactly those weeks', 3.2);

// Pick whoever is least busy during the item, among the rows on screen, as a planner would.
const leastBusy = () => page.evaluate(() => {
  const grid = document.querySelector('.plan-grid').getBoundingClientRect();
  const bottom = Math.min(grid.bottom, innerHeight) - 4;
  const rows = [...document.querySelectorAll('#candWrap tbody tr')].filter((r) => r.querySelector('[data-assign]') && r.getBoundingClientRect().bottom < bottom);
  const busiest = (r) => Math.max(...[...r.querySelectorAll('.cell:not(.dim)')].map((c) => Number(c.textContent)));
  const best = rows.reduce((a, b) => (busiest(b) < busiest(a) ? b : a));
  const box = best.getBoundingClientRect();
  return { name: best.querySelector('.expander').textContent, box: { x: grid.x + 7, y: box.y, w: grid.width - 14, h: box.height } };
});
const assignNext = async (caption, seconds, number) => {
  const pick = await leastBusy();
  await scene(caption.replace('{name}', pick.name), seconds, [pick.box]);
  await page.click(`#candWrap tr:has(.expander:text-is("${pick.name}")) [data-assign]`);
  await page.waitForFunction((n) => document.querySelector('#candWrap h2')?.textContent?.endsWith(`Item ${n}`), number + 1);
};
await assignNext('{name} has room. One click assigns the item', 2.4, 1);
await scene('The next item comes up, and everyone stays in place', 2.2);
await assignNext('{name} has room for the next one', 2, 2);

await page.click('[data-view=load]');
await page.waitForSelector('#view-load .grid');
await scene('See the whole team, week by week', 3);
await page.click('[data-view=week]');
await page.waitForSelector('#view-week table');
await scene('See who is on what, this week and next', 2.6);
await card('Staffing Board', 'Free and open source. Your data stays in your browser.', 3.2);

await browser.close();
server.httpServer.close();

const concat = join(frames, 'list.txt');
writeFileSync(concat, `${list.join('\n')}\n${list[list.length - 1].split('\n')[0]}\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat,
  '-vf', 'fps=4,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none',
  'docs/images/demo.gif']);
rmSync(frames, { recursive: true });

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Captured images, ${(readFileSync('docs/images/demo.gif').length / 1024).toFixed(0)} KB GIF. The page made no external requests and logged no errors.`);
process.exit(0);
