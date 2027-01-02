import { expect, describe, it } from 'vitest';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import type { VehicleKind } from '../src/vehicles/specs';
import type { City } from '../src/world/city';
import { CollisionWorld } from '../src/world/collision';
import { type Prop, Props } from '../src/world/props';
import { Body } from '../src/world/rigid';
import { LOOSE, STUFF, type Stuff, treeStuff } from '../src/world/stuff';

const DT = 1 / 120, KMH = 1 / 3.6;

/** A vehicle rolls at a speed into something that stands 1 m in front of it. */
function crash(kind: VehicleKind, kmh: number, what: string | Stuff, seconds = 3, { aside = 0, throttle = 0, turn = 0 } = {}) {
  const collision = new CollisionWorld(), city = { collision, height: () => 0, net: {}, index: { hospitals: [], tile: 250 }, ready: () => true, inside: () => true } as unknown as City;
  const props = new Props(city as never);
  Object.assign(city, { props });
  const fleet = new Fleet(city), v = fleet.add(new Vehicle(kind, 0, 0, 0, 0)), stuff = typeof what === 'string' ? STUFF[what] : what;
  const x = v.spec.length / 2 + 1 + Math.hypot(stuff.size[0], stuff.size[2]) / 2;
  const prop: Prop = props.add('t', { kind: 'x', stuff, x, y: 0, z: aside, a: turn, ox: 0, oz: 0, pieces: [], hold: stuff.hold ?? 0, blocks: [collision.addPost('t', x, aside, 0.2, true)] });
  fleet.enter(v);
  v.speed = kmh * KMH;
  fleet.update(0, 0);
  let felt = 0, top = 0;
  for (let t = 0; t < seconds; t += DT) {
    felt += fleet.simulate({ throttle, steer: 0, handbrake: false }, DT);
    const b = props.items[0]?.body;
    if (b) { top = Math.max(top, b.speed); expect(Number.isFinite(b.x + b.y + b.z + b.q[0])).toBe(true); expect(b.y).toBeGreaterThan(-0.2); }
  }
  return { v, prop, props, collision, item: props.items[0], felt, top, lost: 1 - v.damage.health, x, kmh: v.speed * 3.6 };
}

describe('things of the street', () => {
  it('come to rest on the ground, whatever way they fall', () => {
    for (const [name, s] of [...Object.entries(STUFF), ...Object.entries(LOOSE).map(([k, v]) => [`loose ${k}`, v] as const), ['tree', treeStuff(0.2, 9, 3)] as const]) {
      const b = new Body(s, 0, 0.5, 0, 0.3);
      Object.assign(b, { vx: 6, vy: 2, vz: 1, wx: 2, wy: 3, wz: -4 });
      for (let t = 0; t < 30 && !b.asleep; t += DT) b.step(DT, 0, () => null);
      expect(b.asleep, name).toBe(true);
      expect(b.volume().y, name).toBeGreaterThan(0);
      expect(Math.hypot(b.x, b.z), name).toBeLessThan(25);
    }
  });

  it('stay where they stand when nobody touches them', () => {
    for (const s of Object.values(STUFF).filter((o) => !o.hold)) {
      const b = new Body(s, 1, 0, 2, 0.7);
      for (let t = 0; t < 2; t += DT) b.step(DT, 0, () => null);
      expect(Math.hypot(b.x - 1, b.z - 2)).toBeLessThan(0.05);
      expect(b.upright).toBeGreaterThan(0.999);
    }
  });

  it('a container is thrown, tipped over and emptied by a fast car, which carries on', () => {
    let tipped = 0;
    for (let n = 0; n < 6; n++) {
      const r = crash('auto', 70, 'dump', 5, { aside: n * 0.12, turn: n * 0.2 });
      expect(r.kmh).toBeGreaterThan(20);
      expect(r.lost).toBeLessThan(0.3);
      expect(r.top).toBeGreaterThan(8);
      expect(r.props.items.filter((o) => o.kind === 'bag').length).toBeGreaterThan(3);
      if (r.item.body.upright < 0.5) tipped++;
      // People can walk where it stood.
      expect(r.collision.push(r.x, n * 0.12, 0.3)).toBeNull();
    }
    expect(tipped).toBeGreaterThan(1);
  });

  it('light things hardly slow a car down and do not damage it', () => {
    for (const w of ['chair', 'table', 'bag', 'board', 'sign', 'ecobike', 'basket']) {
      const r = crash('auto', 60, w, 1);
      expect(r.felt * 3.6, w).toBeLessThan(6);
      expect(r.lost, w).toBeLessThan(0.02);
    }
  });

  it('a fixed post holds at low speed and is torn off at high speed', () => {
    const slow = crash('auto', 15, 'streetlight'), fast = crash('auto', 80, 'streetlight');
    expect(slow.item).toBeUndefined();
    expect(slow.kmh).toBeLessThan(2);
    expect(fast.item.body.upright).toBeLessThan(0.5);
    expect(fast.kmh).toBeGreaterThan(30);
    expect(fast.lost).toBeGreaterThan(0.03);
  });

  it('the heavier the vehicle, the less it feels', () => {
    const [a, b, c] = (['moto', 'auto', 'camion'] as const).map((k) => crash(k, 50, 'dump', 1).felt);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c * 2);
  });

  it('a bicycle never gets through a statue, a thick tree stops a car, a thin one breaks', () => {
    expect(crash('bici', 25, 'statue').item).toBeUndefined();
    expect(crash('auto', 60, treeStuff(0.3, 15, 4)).item).toBeUndefined();
    expect(crash('auto', 90, treeStuff(0.11, 4, 1.5)).item).toBeDefined();
  });

  it('repeated blows end up breaking what holds', () => {
    const stuff = { ...STUFF.sign };
    const city = { collision: new CollisionWorld(), height: () => 0 }, props = new Props(city);
    props.add('t', { kind: 'sign', stuff, x: 3, y: 0, z: 0, a: 0, ox: 0, oz: 0, pieces: [], hold: stuff.hold!, blocks: [] });
    let blows = 0;
    while (!props.items.length && blows++ < 20) {
      const v = new Vehicle('auto', 0, 0, 0, 0);
      v.x = 2.94 - v.spec.length / 2;
      v.speed = 1.6;
      props.step(DT, [v], () => true, () => {});
    }
    expect(blows).toBeGreaterThan(1);
    expect(blows).toBeLessThan(8);
  });

  it('a parked bicycle is thrown and bent, the car is not', () => {
    const r = crash('auto', 50, { size: [0.1, 0.1, 0.1], mass: 1 }, 0.01), city = { collision: r.collision, height: () => 0, net: {}, index: { hospitals: [], tile: 250 }, ready: () => true, inside: () => true, props: r.props } as unknown as City;
    const fleet = new Fleet(city), car = fleet.add(new Vehicle('auto', 0, 0, 40, 0)), bike = fleet.add(new Vehicle('bici', 0, 4, 40.3, 1.2));
    fleet.enter(car);
    car.speed = 50 * KMH;
    fleet.update(0, 40);
    for (let t = 0; t < 4; t += DT) fleet.simulate({ throttle: 0, steer: 0, handbrake: false }, DT);
    expect(bike.fallen).toBe(true);
    expect(Math.hypot(bike.x - 4, bike.z - 40.3)).toBeGreaterThan(4);
    expect(bike.damage.health).toBeLessThan(0.9);
    expect(car.damage.health).toBe(1);
    expect(car.speed * 3.6).toBeGreaterThan(25);
    // And somebody can pick it up.
    fleet.leave(car);
    fleet.enter(bike);
    expect(bike.fallen).toBe(false);
    expect(bike.im).toBeCloseTo(1 / bike.spec.mass);
  });

  it('what flies knocks people down, what is light does not', () => {
    const blow = (mass: number, speed: number) => {
      const props = new Props({ collision: new CollisionWorld(), height: () => 0 }), stuff = { ...STUFF.dump, spill: undefined, mass };
      const body = new Body(stuff, 0, 0, 0, 0);
      body.vx = speed;
      props.items.push({ owner: '', kind: 'x', body, stuff, vehicle: null, floor: 0, fx: 0, fz: 0, rest: 0, own: false, object: { quaternion: { set() {} }, position: { set() {} } } as never });
      return props.knock(1.1, 0, 0.3, 0, 0)!.speed;
    };
    expect(blow(170, 10)).toBeGreaterThan(5);
    expect(blow(1, 10)).toBeLessThan(0.3);
  });

  it('somebody on foot pushes a chair, not a container', () => {
    for (const [w, moves] of [['chair', true], ['dump', false]] as const) {
      const collision = new CollisionWorld(), props = new Props({ collision, height: () => 0 });
      props.add('t', { kind: w, stuff: STUFF[w], x: 1.5, y: 0, z: 0, a: 0, ox: 0, oz: 0, pieces: [], hold: 0, blocks: [collision.addPost('t', 1.5, 0, 0.2, true)] });
      let x = 0;
      for (let t = 0; t < 2; t += DT) {
        x += 2 * DT;
        props.shove(x, 0, 0.32, 2, 0, DT);
        x += (collision.push(x, 0, 0.32)?.[0] ?? 0) + (props.push(x, 0, 0.32)?.[0] ?? 0);
        props.step(DT, [], () => false, () => {});
      }
      if (moves) expect(props.items[0].body.x).toBeGreaterThan(2.5); else expect(props.items.length).toBe(0);
    }
  });
});
