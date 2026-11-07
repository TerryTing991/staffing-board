// Regenerates public/example-40.json: fictional people and projects for the demo.
// Deterministic, so running it again produces the same file.
// Everyone is kept busy from the first project to the last: when someone's work ends, their
// next item starts straight away, so nobody has an empty week. On top of that, some people carry
// much more than others, so the team shows real differences. Each project has 6 to 10 people.
// The team also changes, seen from the example's "today" of 2026-11-06. Three people leave: Gia has
// gone and her work was handed over, Uma has gone and hers still needs someone, and Owen has given
// notice. Two people join: Elio has started, and Faye starts in January.
import fs from 'node:fs';

let seed = 20261106;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const day = (text) => Math.floor(Date.parse(`${text}T00:00:00Z`) / 864e5);
const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

const names = 'Ava Ben Cara Dan Eve Finn Gia Hugo Iris Jack Kai Lena Max Nora Owen Pia Quinn Rosa Sam Tara Uma Vic Wes Xena Yara Zane Abel Bea Cole Dina'.split(' ');
const LAST_DAYS = { Gia: '2026-10-16', Uma: '2026-10-30', Owen: '2026-12-18' };
const JOINED = { Elio: '2026-10-05', Faye: '2027-01-04' };
const HANDED_OVER = ['Gia'];
const members = [...names, ...Object.keys(JOINED)].map((name, i) => ({
  id: `m${String(i + 1).padStart(2, '0')}`,
  name,
  order: i + 1,
  ...(JOINED[name] ? { joinedOn: JOINED[name] } : {}),
  ...(LAST_DAYS[name] ? { leftOn: LAST_DAYS[name] } : {}),
}));
const labels = ['Website', 'Billing', 'Mobile', 'Data', 'Support', 'Security', 'Search', 'Reports'];

const FIRST = day('2026-08-03'); // a Monday
const LAST = day('2028-05-28'); // a Sunday
const joinOf = (m) => (JOINED[m.name] ? day(JOINED[m.name]) : FIRST);
const lastOf = (m) => (m.leftOn ? day(m.leftOn) : LAST);

// The first and last projects line up with the ends of the timeline, so all 30 people fit there.
const plans = [];
for (let n = 1; n <= 40; n++) {
  // The first five finish soon after the example's today, so Overview has closings to show.
  const rolled = int(120, 240);
  const dur = [109, 116, 130, 137, 142][n - 1] ?? rolled;
  let start;
  if (n <= 5) start = FIRST;
  else if (n > 32) start = LAST - dur;
  else start = FIRST + Math.round(((n - 5) / 28) * (LAST - FIRST - dur)) + int(-10, 10);
  start = Math.max(FIRST, start);
  plans.push({ id: `p${String(n).padStart(2, '0')}`, n, start, end: Math.min(LAST, start + dur), max: int(8, 10), entries: [], people: new Set() });
}

const place = (plan, memberId, a, b) => {
  plan.people.add(memberId);
  plan.entries.push({ memberId, a, b });
  const it = { a, b };
  held.get(memberId).push(it);
};
const held = new Map(members.map((m) => [m.id, []]));
const freeFrom = new Map(members.map((m) => [m.id, joinOf(m)]));

// Always extend whoever runs out of work first.
for (;;) {
  const waiting = members.filter((m) => freeFrom.get(m.id) <= lastOf(m)).sort((p, q) => freeFrom.get(p.id) - freeFrom.get(q.id) || rnd() - 0.5);
  const m = waiting[0];
  if (!m) break;
  const d = freeFrom.get(m.id);
  // Near the end, finish on a project that runs to the last day.
  const finishing = LAST - d < 130;
  const open = plans
    .filter((p) => p.start <= d && p.end >= d && !p.people.has(m.id) && p.entries.length < p.max && (!finishing || p.end === LAST))
    .sort((p, q) => {
      const roomP = p.end - d >= 21 ? 0 : 1;
      const roomQ = q.end - d >= 21 ? 0 : 1;
      return roomP - roomQ || p.entries.length - q.entries.length || p.end - q.end;
    });
  const plan = open[0] ?? plans
    .filter((p) => p.start <= d && p.end >= d && !p.people.has(m.id) && p.entries.length < 10)
    .sort((p, q) => Number(q.end === LAST) - Number(p.end === LAST) || p.entries.length - q.entries.length)[0];
  if (!plan) throw new Error(`No project for ${m.name} on ${iso(d)}. Change the seed.`);
  const start = Math.max(plan.start, joinOf(m), d - int(0, 7));
  let end = Math.min(plan.end, d + int(35, 110));
  if (finishing && plan.end === LAST) end = LAST;
  place(plan, m.id, start, end);
  freeFrom.set(m.id, end + 1);
}

// Some people take on far more than others. The shuffle keeps this from following the alphabet.
// Owen is one of the busy people, so his departure leaves plenty to hand over.
const CHOSEN = { Owen: 0, Gia: 1, Uma: 1, Elio: 1, Faye: 2 };
const order = members.filter((m) => !(m.name in CHOSEN)).map((m) => ({ m, tie: rnd() })).sort((p, q) => p.tie - q.tie).map((x) => x.m);
const tier = new Map([
  ...order.map((m, i) => [m.id, i < 4 ? 0 : i < 12 ? 1 : 2]),
  ...members.filter((m) => m.name in CHOSEN).map((m) => [m.id, CHOSEN[m.name]]),
]);
const limit = [5, 3, 2];

const peak = (id, a, b) => {
  let most = 0;
  for (let t = a; t <= b; t++) most = Math.max(most, held.get(id).filter((h) => h.a <= t && t <= h.b).length);
  return most;
};
// Fill each project to its planned size. Each extra item leans towards one group, so the busy
// people get the most, the middle group a fair share, and the lightest group an occasional second item.
for (const plan of plans) {
  while (plan.entries.length < plan.max) {
    const a = plan.start + int(0, Math.floor((plan.end - plan.start) * 0.5));
    const b = Math.min(plan.end, a + int(45, 150));
    const roll = rnd();
    const wanted = roll < 0.48 ? 0 : roll < 0.88 ? 1 : 2;
    const who = members
      .filter((m) => !plan.people.has(m.id) && joinOf(m) <= a && a <= lastOf(m) - 14)
      .map((m) => ({ m, load: peak(m.id, a, b), away: Math.abs(tier.get(m.id) - wanted), tie: rnd() }))
      .filter((x) => x.load < limit[tier.get(x.m.id)])
      .sort((p, q) => p.away - q.away || (wanted === 0 ? q.load - p.load : p.load - q.load) || p.tie - q.tie)[0];
    if (!who) break;
    place(plan, who.m.id, a, b);
  }
}

// Apply the departures the way the app does: the person keeps the part they worked, and the rest
// becomes a separate item that was either handed over or still needs someone.
const stillHere = (m, a, b) => joinOf(m) <= a && b <= lastOf(m);
for (const leaver of members.filter((m) => m.leftOn)) {
  const last = lastOf(leaver);
  for (const plan of plans) {
    for (const entry of plan.entries.filter((e) => e.memberId === leaver.id && e.b > last)) {
      const a = last + 1;
      const b = entry.b;
      entry.b = last;
      let next = null;
      if (HANDED_OVER.includes(leaver.name)) {
        const room = plan.people.size < 10;
        const who = members
          .filter((m) => !m.leftOn && stillHere(m, a, b) && (room ? !plan.people.has(m.id) : plan.people.has(m.id)))
          .map((m) => ({ m, load: peak(m.id, a, b), tie: rnd() }))
          .filter((x) => x.load < limit[tier.get(x.m.id)])
          .sort((p, q) => Number(q.m.name === 'Elio') - Number(p.m.name === 'Elio') || p.load - q.load || p.tie - q.tie)[0];
        if (!who) throw new Error(`Nobody can take over from ${leaver.name} in ${plan.id}. Change the seed.`);
        next = who.m.id;
        plan.people.add(next);
        held.get(next).push({ a, b });
      }
      plan.entries.push({ memberId: next, a, b, continues: entry });
    }
  }
}

// Everyone else joined on a random weekday in the three years before the first project. This has
// its own random numbers, so changing it leaves the assignments above exactly as they are.
let joinSeed = 20230803;
const joinRnd = () => { joinSeed = (joinSeed * 1664525 + 1013904223) >>> 0; return joinSeed / 4294967296; };
const EARLIEST_JOIN = day('2023-08-03');
for (const m of members.filter((x) => !x.joinedOn)) {
  let d;
  do d = EARLIEST_JOIN + Math.floor(joinRnd() * (FIRST - EARLIEST_JOIN));
  while ([0, 6].includes(new Date(d * 864e5).getUTCDay()));
  m.joinedOn = iso(d);
}

const projects = plans.map((p) => ({ id: p.id, name: `Example ${labels[(p.n - 1) % labels.length]} ${String(p.n).padStart(2, '0')}`, start: iso(p.start), end: iso(p.end) }));
const items = plans.flatMap((p) => {
  const originals = p.entries.filter((e) => !e.continues).sort((x, y) => x.a - y.a);
  return originals.flatMap((e, x) => {
    const n = x + 1;
    const base = `i${String(p.n).padStart(2, '0')}_${String(n).padStart(2, '0')}`;
    const first = { id: base, projectId: p.id, no: n, title: `Item ${n}`, start: iso(e.a), end: iso(e.b), memberId: e.memberId };
    const rest = p.entries.find((c) => c.continues === e);
    return rest
      ? [first, { id: `${base}c`, projectId: p.id, no: n + 0.01, title: `Item ${n} (continued)`, start: iso(rest.a), end: iso(rest.b), memberId: rest.memberId }]
      : [first];
  });
});

fs.writeFileSync(new URL('../public/example-40.json', import.meta.url), JSON.stringify({ members, projects, items }));
console.log(`Wrote ${projects.length} projects, ${items.length} items and ${members.length} people.`);
