import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Benchmark, quantile } from '../src/bench';
import { inRing } from '../src/map/geo';
import { RoadNetwork } from '../src/map/roads';
import type { MapIndex } from '../src/map/types';
import { Missions, type Me } from '../src/missions/missions';
import { check, type Mission } from '../src/missions/script';
import { People } from '../src/player/people';
import { Progress } from '../src/save';
import { Vehicle } from '../src/vehicles/fleet';
import { along, StreetGraph } from '../src/vehicles/graph';

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const index: MapIndex = read('public/map/almagro/index.json');
const net = new RoadNetwork(read('public/map/almagro/roads.json')), graph = new StreetGraph(net);
const inside = (x: number, z: number) => index.limit.some((r) => inRing(r, x, z));
const files = readdirSync('src/missions/files').map((f) => read(`src/missions/files/${f}`) as Mission);
const entrega = files.find((m) => m.id === 'la-entrega')!;
/** Nobody burns anything, nobody calls anybody. */
const peace = { pour: () => {}, ignite: () => {}, flames: () => null, watched: () => false, alert: () => 0, forget: () => {}, dusk: () => {} };
const DT = 1 / 20;

const memory = (was: Record<string, string> = {}) => ({ was, getItem: (k: string) => was[k] ?? null, setItem: (k: string, v: string) => { was[k] = v; } });

describe('mission files', () => {
  it.each(files)('$id names only people, vehicles and places that exist, all within reach', (m) => expect(check(m, graph, net, inside)).toEqual([]));
  it('are refused when a place, a name or a language is missing', () => {
    const m: Mission = structuredClone(entrega);
    m.places.deposito.corner = 'Avenida Corrientes';
    m.contact = 'nobody';
    m.offer[0].fr = '';
    const bad = check(m, graph, net, inside).join('\n');
    for (const w of ['deposito: No such place', '"nobody" is not in cast', 'lacks one of its languages']) expect(bad).toContain(w);
  });
});

/** The mission on the real streets, with real people, and a player who is moved by hand. */
function play(store = memory()) {
  const progress = new Progress(store), people = new People(graph), fleet = new Set<Vehicle>(), said: string[] = [];
  const me: Me = { x: 0, z: 0, vehicle: null, driving: false, up: true };
  const missions = new Missions([entrega], graph, progress, {
    spawn: (kind, paint, at) => { const v = new Vehicle(kind, paint, at.x, at.z, at.angle); fleet.add(v); return v; },
    free: (at) => [...fleet].every((v) => v.distance(at.x, at.z) > 5),
    release: (v, gone) => { if (gone) fleet.delete(v); },
    has: (v) => fleet.has(v),
    post: (at, woman, tint) => people.post(at.x, at.z, at.angle, woman, tint),
    around: (w) => people.has(w), dismiss: (w) => people.dismiss(w),
    put: (at) => Object.assign(me, { x: at.x, z: at.z, vehicle: null, driving: false }),
    send: () => false, vehicles: () => fleet, ...peace,
    say: (t) => said.push(t),
  });
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) missions.update(DT, me); };
  const go = (name: string) => { const s = missions.spot(entrega, name); Object.assign(me, { x: s.x + 1, z: s.z, vehicle: null, driving: false }); run(0.1); };
  const accept = () => { go('beto'); missions.next(me); while (!missions.asks) missions.next(me); missions.answer(true); run(0.1); };
  const board = () => { const v = missions.vehicle('camion')!; Object.assign(me, { x: v.x, z: v.z, vehicle: v, driving: true }); run(0.1); return v; };
  const arrive = (v: Vehicle) => { const s = missions.spot(entrega, 'deposito'); Object.assign(v, { x: s.x, z: s.z, heading: s.angle }); v.speed = 0; Object.assign(me, { x: s.x, z: s.z }); run(1); };
  const deliver = () => { go('mirta'); missions.next(me); while (missions.talking) missions.next(me); };
  return { missions, progress, people, fleet, me, said, run, go, accept, board, arrive, deliver, store };
}

describe('La entrega', () => {
  it('is played from the offer to the pay, and only once at the full price', () => {
    const g = play(), { missions, progress } = g;
    g.accept();
    expect([missions.phase, missions.current!.type, g.fleet.size]).toEqual(['run', 'board', 1]);
    const v = g.board();
    expect(missions.current!.type).toBe('drive');
    g.run(1);
    // Follow the way: the calls come on time, and the second one is true.
    expect(missions.guide.left).toBeGreaterThan(1300);
    const plan = graph.route(graph.closest(v.x, v.z, v.heading)!, missions.spot(entrega, 'deposito'))!, calls = new Set<string>();
    for (const e of plan) for (let s = 1; s < e.length; s += 12) {
      const p = along(e.pts, s, 0);
      Object.assign(v, { x: p.x, z: p.z, heading: p.angle });
      v.speed = 12;
      Object.assign(g.me, { x: p.x, z: p.z });
      g.run(1);
      if (missions.call) calls.add(missions.call.es);
      if (e === plan.at(-1) && s > 40) break;
    }
    expect(calls.size).toBe(2);
    g.arrive(v);
    expect(missions.current!.type).toBe('talk');
    g.deliver();
    expect([missions.phase, progress.cash, progress.missions['la-entrega']]).toEqual(['idle', 180000, { done: 1, best: 180000 }]);
    expect(new Progress(g.store).cash).toBe(180000);
    g.accept(); g.arrive(g.board()); g.deliver();
    expect([progress.cash, progress.missions['la-entrega']]).toEqual([270000, { done: 2, best: 180000 }]);
  }, 30000);

  it('pays less for a shaken load, and fails when it is lost', () => {
    const g = play();
    g.accept();
    const v = g.board();
    g.missions.shock(v, 5);
    g.missions.shock(v, 5); // the same blow
    expect(g.missions.cargo).toBeCloseTo(0.7);
    g.arrive(v); g.deliver();
    expect(g.progress.cash).toBe(148000);
    g.accept();
    const w = g.board();
    for (let i = 0; i < 3; i++) { g.missions.shock(w, 20); g.run(1.2); }
    expect([g.missions.phase, g.missions.reason]).toEqual(['failed', 'La marchandise est en miettes']);
  });

  it('fails for a wreck, a desertion, a fall or a delay, and starts again with a sound truck', () => {
    const ways: [string, (g: ReturnType<typeof play>, v: Vehicle) => void][] = [
      ['Le véhicule est détruit', (_, v) => { v.damage.health = 0.1; }],
      ['Vous avez abandonné le véhicule', (g) => Object.assign(g.me, { x: g.me.x + 200, vehicle: null, driving: false })],
      ['Vous avez perdu connaissance', (g) => { g.me.up = false; }],
      ['Trop tard : plus personne ne vous attend', (g) => g.run(361)],
    ];
    for (const [reason, spoil] of ways) {
      const g = play();
      g.accept();
      const v = g.board();
      spoil(g, v);
      g.run(0.1);
      expect([g.missions.phase, g.missions.reason]).toEqual(['failed', reason]);
      g.me.up = true;
      g.missions.answer(true);
      g.run(0.1);
      const now = g.missions.vehicle('camion')!;
      expect([g.missions.phase, g.missions.current!.type, now.damage.health, g.missions.cargo]).toEqual(['run', 'board', 1, 1]);
      expect(Math.hypot(g.me.x - now.x, g.me.z - now.z)).toBeLessThan(30);
      g.arrive(g.board()); g.deliver();
      expect(g.progress.cash).toBe(180000);
    }
  });

  it('can be refused, and asked again later', () => {
    const g = play();
    g.go('beto');
    g.missions.next(g.me);
    while (!g.missions.asks) g.missions.next(g.me);
    g.missions.answer(false);
    expect(g.missions.speech).toEqual(entrega.refused);
    g.missions.next(g.me);
    expect([g.missions.phase, g.progress.cash]).toEqual(['idle', 0]);
    g.accept();
    expect(g.missions.phase).toBe('run');
  });

  it('keeps its people in place, however far the player goes', () => {
    const g = play();
    g.go('beto');
    const s = g.missions.spot(entrega, 'mirta');
    for (let i = 0; i < 400; i++) g.people.update(DT, -900, 900, null, []);
    expect(g.people.positions().some((w) => Math.hypot(w.x - s.x, w.z - s.z) < 1)).toBe(true);
  });
});

/** La quema on the real streets: the fire and the police are played by hand. */
function burn(done: string[] = ['la-entrega', 'la-cola']) {
  const progress = new Progress(memory()), people = new People(graph), fleet = new Set<Vehicle>(), me: Me = { x: 0, z: 0, vehicle: null, driving: false, up: true };
  for (const id of done) progress.missions[id] = { done: 1, best: 1 };
  const city = { lit: new Map<Vehicle, number>(), alert: 0, seen: false, hour: 12, petrol: 0, forgot: 0 }, paid: { pay: number; less: string[] }[] = [];
  const order = ['la-entrega', 'la-cola', 'la-quema'].map((id) => files.find((m) => m.id === id)!), quema = order[2];
  const missions = new Missions(order, graph, progress, {
    spawn: (kind, paint, at) => { const v = new Vehicle(kind, paint, at.x, at.z, at.angle); fleet.add(v); return v; },
    free: (at) => [...fleet].every((v) => v.distance(at.x, at.z) > 5), release: (v, gone) => { if (gone) fleet.delete(v); }, has: (v) => fleet.has(v),
    post: (at, woman, tint) => people.post(at.x, at.z, at.angle, woman, tint), around: (w) => people.has(w), dismiss: (w) => people.dismiss(w),
    put: (at) => Object.assign(me, { x: at.x, z: at.z, vehicle: null, driving: false }), send: () => false, vehicles: () => fleet, say: () => {},
    pour: (_, _x, _z, l) => { city.petrol += l; }, ignite: (v) => city.lit.set(v, 0.1), flames: (v) => city.lit.get(v) ?? null, watched: () => city.seen,
    alert: () => city.alert, forget: () => { city.forgot++; city.lit.clear(); city.alert = 0; }, dusk: (h) => { city.hour = h; },
  });
  missions.onDone = (_, pay, less) => paid.push({ pay, less });
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) missions.update(DT, me); };
  const go = (x: number, z: number, vehicle: Vehicle | null = null) => { Object.assign(me, { x, z, vehicle, driving: !!vehicle }); if (vehicle) Object.assign(vehicle, { x, z }); run(0.1); };
  const at = (name: string) => missions.spot(quema, name);
  const meet = () => { go(at('beto').x + 1, at('beto').z); missions.next(me); while (missions.talking && !missions.asks) missions.next(me); };
  const use = (seconds: number) => { me.uses = true; run(seconds); me.uses = false; };
  /** From the offer to the side of the pick-up. */
  const reach = () => {
    meet(); missions.answer(true); run(0.1);
    go(at('bidon').x, at('bidon').z); use(0.1);
    const car = missions.vehicle('auto')!;
    go(car.x, car.z, car); run(0.2);
    go(at('esquina').x, at('esquina').z, car); run(1);
    return car;
  };
  const beside = () => { const v = missions.vehicle('camioneta')!; go(v.x - Math.sin(v.heading) * -1.6, v.z + Math.cos(v.heading) * -1.6); return v; };
  return { missions, progress, people, fleet, me, city, paid, run, go, at, meet, use, reach, beside };
}

describe('La quema', () => {
  it('opens after La cola; until then Beto has his first job to give, and is one person', () => {
    const offers = (done: string[]) => burn(done).missions.offers().map((m) => m.id).sort();
    expect(offers([])).toEqual(['la-entrega']);
    expect(offers(['la-entrega'])).toEqual(['la-cola', 'la-entrega']);
    expect(offers(['la-entrega', 'la-cola'])).toEqual(['la-cola', 'la-quema']);
    const g = burn();
    g.go(g.at('beto').x + 1, g.at('beto').z);
    expect(g.people.positions().filter((w) => Math.hypot(w.x - g.at('beto').x, w.z - g.at('beto').z) < 4).length).toBe(1);
  });

  it('is announced by a call', () => {
    const g = burn();
    g.go(3000, 3000);
    const heard = new Set<string>();
    for (let i = 0; i < 60; i++) { g.run(1); if (g.missions.call) heard.add(`${g.missions.name(g.missions.call.who)} ${g.missions.phone}`); }
    expect([...heard]).toEqual(['Beto true']);
    expect(g.missions.call).toBeNull();
  });

  it('is played from the can of petrol to the pay', () => {
    const g = burn(), { missions, city } = g, step = () => missions.current?.type;
    g.reach();
    expect([step(), missions.can, city.hour]).toEqual(['burn', 'held', 22]);
    g.use(3);
    expect(city.petrol).toBe(0); // from the car, and too far
    const v = g.beside();
    g.use(2);
    expect(missions.work).toBeCloseTo(0.5, 1);
    g.run(2);
    expect(step()).toBe('burn');
    g.use(2.2);
    expect([step(), city.lit.has(v), missions.can]).toEqual(['flee', true, null]);
    g.go(v.x + 100, v.z);
    expect(missions.order).toContain('Fuyez');
    // Seen: away from the fire is not enough.
    city.alert = 1;
    missions.report(1);
    g.go(v.x + 300, v.z);
    expect([step(), missions.order.includes('cherche')]).toEqual(['flee', true]);
    city.alert = 0;
    g.run(0.1);
    expect([step(), missions.phone]).toEqual(['phone', true]);
    while (missions.talking) missions.next(g.me);
    expect(g.paid).toEqual([{ pay: 187000, less: ['la police a été prévenue'] }]);
  });

  it('pays half when somebody died', () => {
    const g = burn();
    g.reach();
    const v = g.beside();
    g.missions.death();
    g.use(4.2);
    g.go(v.x + 300, v.z);
    while (g.missions.talking) g.missions.next(g.me);
    expect(g.progress.cash).toBe(110000);
  });

  it('fails in front of the firefighters or when the fire dies, and starts again next to a new pick-up', () => {
    const ways: [string, (g: ReturnType<typeof burn>) => void][] = [['Les bomberos vous ont vu près du feu', (g) => { g.city.seen = true; }], ['Le feu s\'est éteint trop vite', (g) => { g.city.lit.clear(); g.run(6); }]];
    for (const [reason, spoil] of ways) {
      const g = burn();
      g.reach();
      const was = g.beside();
      g.use(4.2);
      g.run(1);
      spoil(g);
      g.run(0.1);
      expect([g.missions.phase, g.missions.reason]).toEqual(['failed', reason]);
      g.city.seen = false;
      g.missions.answer(true);
      g.run(0.1);
      const now = g.missions.vehicle('camioneta')!, car = g.missions.vehicle('auto')!;
      expect([g.missions.current!.type, g.missions.can, g.city.forgot, now !== was || now.burnt === 0]).toEqual(['burn', 'held', 1, true]);
      for (const o of [now, car]) expect(Math.hypot(o.x - g.me.x, o.z - g.me.z)).toBeLessThan(60);
    }
  });
});

describe('the saved game', () => {
  it('takes over the takings of the taxi from before, and travels as a text', () => {
    const a = new Progress(memory({ 'gta-caba:taxi': '{"cash":6375,"rides":1}' }));
    expect([a.cash, a.rides]).toEqual([6375, 1]);
    a.missions['la-entrega'] = { done: 1, best: 5 };
    const b = new Progress(memory());
    expect(b.import(`\n${a.export()} `)).toBeNull();
    expect(b.export()).toBe(a.export());
  });
  it('refuses a damaged text and keeps what it had', () => {
    const p = new Progress(memory());
    p.earn(1000);
    const good = p.export();
    for (const t of ['', 'hola', '{}', good.slice(0, -4), good.replace('1000', '-5'), good.replace('1000', '"x"'), good.replace('"version":2', '"version":9'), good.replace('{}', '{"<b>":{"done":1,"best":1}}')]) expect(p.import(t), t).toBeTruthy();
    expect(p.export()).toBe(good);
  });
  it('lives without storage', () => {
    const p = new Progress({ getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    p.earn(5);
    p.save();
    expect([p.cash, p.kept]).toEqual([5, false]);
  });
});

describe('the frame rate test', () => {
  it('leaves the change of quality aside and reports each one', () => {
    const asked: string[] = [], b = new Benchmark(['basse', 'haute'], (q) => asked.push(q));
    b.tick(16, 5);
    for (let i = 0; !b.done && i < 5000; i++) { const t = asked.length > 1 ? 40 : 20; b.tick(t, t / 4); }
    expect(asked).toEqual(['basse', 'haute']);
    expect(b.results.map((r) => [r.quality, r.median, r.work])).toEqual([['basse', 20, 5], ['haute', 40, 10]]);
    expect(b.results[0].frames).toBeGreaterThan(390);
    const text = b.report({ machine: 'GPU', browser: 'B', screen: '1 × 1', pixels: '1', date: 'x' });
    expect(text).toContain('Qualité basse : 50 images/s');
    expect(quantile([3, 1, 2], 0.5)).toBe(2);
  });
});
