// Rebuilds the README screenshots and GIF from the production build, using only fictional data.
// Also fails if the page contacts any other host. Needs Google Chrome and ffmpeg. Run `npm run build` first.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4179, strictPort: true } });
const url = 'http://localhost:4179/';
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, colorScheme: 'light' });
const page = await context.newPage();
await page.clock.setFixedTime(new Date('2026-11-06T09:00:00'));

const problems = [];
page.on('request', (r) => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) problems.push(`external request: ${r.url()}`); });
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });

const frames = mkdtempSync(join(tmpdir(), 'staffing-frames-'));
const list = [];
const frame = async (seconds) => {
  await page.waitForTimeout(80);
  const file = join(frames, `f${list.length}.png`);
  await page.screenshot({ path: file });
  list.push(`file '${file}'\nduration ${seconds}`);
};

await page.goto(url);
await frame(2);
await page.click('#welcomeExample');
await page.waitForSelector('#overviewList table');
await frame(2);
await page.click('#toggleNew');
await page.fill('#npName', 'Website relaunch');
await page.fill('#npStart', '2027-02-01');
await page.fill('#npEnd', '2027-06-30');
await page.fill('#npCount', '4');
await frame(2);
await page.click('#newProject button[type=submit]');
await page.waitForFunction(() => document.querySelector('#projectButton')?.textContent?.includes('Website relaunch'));
await frame(2);
await page.click('[data-view=assign]');
await page.waitForFunction(() => document.querySelector('#candWrap h2')?.textContent?.includes('Website relaunch'));
await frame(2.5);
await page.waitForTimeout(4100);
await page.screenshot({ path: 'docs/images/plan.png' });
for (let i = 0; i < 3; i++) {
  // Pick whoever is least busy during the item, as a planner would.
  await page.evaluate(() => {
    const busiest = (r) => Math.max(...[...r.querySelectorAll('.cell:not(.dim)')].map((c) => Number(c.textContent)));
    const rows = [...document.querySelectorAll('#candWrap tbody tr')].filter((r) => r.querySelector('[data-assign]'));
    rows.reduce((a, b) => (busiest(b) < busiest(a) ? b : a)).querySelector('[data-assign]').click();
  });
  await page.waitForFunction((n) => document.querySelector('#candWrap h2')?.textContent?.endsWith(`Item ${n}`), i + 2);
  await frame(1.6);
}
await page.click('[data-view=load]');
await page.waitForSelector('#view-load .grid');
await page.waitForTimeout(4100);
await frame(3);
await page.click('[data-view=data]');
await page.click('#loadExample');
await page.click('#loadExample');
await page.waitForTimeout(100);
await page.click('[data-view=load]');
await page.waitForSelector('#view-load .grid');
await page.waitForTimeout(4100);
await page.screenshot({ path: 'docs/images/team-load.png' });

await browser.close();
server.httpServer.close();

const concat = join(frames, 'list.txt');
writeFileSync(concat, `${list.join('\n')}\n${list[list.length - 1].split('\n')[0]}\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat,
  '-vf', 'fps=4,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none',
  'docs/images/demo.gif']);
rmSync(frames, { recursive: true });

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Captured images. The page made no external requests and logged no errors.');
process.exit(0);
