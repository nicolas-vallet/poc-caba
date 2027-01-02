import { readFileSync } from 'node:fs';
import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { RoadNetwork } from '../src/map/roads';
import type { Service } from '../src/map/types';
import { Progress } from '../src/save';
import { bill, Services, WORK } from '../src/services';
import { Fleet, Vehicle } from '../src/vehicles/fleet';
import { SPECS, type VehicleKind } from '../src/vehicles/specs';

const read = (f: string) => JSON.parse(readFileSync(`public/map/almagro/${f}`, 'utf8'));
const list: Service[] = read('services.json'), net = new RoadNetwork(read('roads.json'));
const shop: Service = { kind: 'garage', name: 'Taller', address: '', x: 0, z: 0 }, bank: Service = { kind: 'bank', name: 'Banco', address: '', x: 50, z: 0 };
const purse = (cash: number, kept = 0) => { const p = new Progress(null); p.cash = cash; p.bank = kept; return p; };
const wreck = () => { const v = new Vehicle('auto', 0, 2, 0, 0); for (let n = 0; n < 3; n++) v.damage.hit(SPECS.auto, 2, 0.5, -1, 0, 9); return v; };

describe('the banks and workshops of Almagro', () => {
  it('stand on the street of their address: workshops at the kerb, banks on the pavement', () => {
    expect(list.filter((s) => s.kind === 'bank').length).toBeGreaterThan(10);
    expect(list.filter((s) => s.kind === 'garage').length).toBeGreaterThan(20);
    for (const s of list) {
      const hit = net.nearest(s.x, s.z, (r) => r.cls !== 'service')!, d = Math.hypot(hit.x - s.x, hit.z - s.z);
      if (s.kind === 'garage') expect(d, s.name).toBeLessThan(hit.road.width / 2);
      else expect(d, s.name).toBeLessThan(hit.road.width / 2 + 3);
    }
  });
});

describe('a workshop', () => {
  it('makes the vehicle new again for a price that follows the damage', () => {
    const p = purse(20000, 200000), s = new Services([shop, bank], p), v = wreck(), price = bill(v);
    let done = 0;
    s.onRepaired = (o, _, paid) => { o.damage.mend(); done = paid; };
    expect(price).toBeGreaterThan(20000);
    expect(s.near(2, 0, true)).toBe(shop);
    expect(s.near(2, 0, false)).toBeNull();
    expect(s.repair(v, shop)).toBeNull();
    for (let t = 0; t < WORK + 0.1; t += 0.05) s.update(0.05, 2, 0);
    expect(done).toBe(price);
    expect([p.cash, p.bank]).toEqual([0, 220000 - price]);
    expect([v.damage.health, v.damage.bend, v.damage.dents.length, bill(v)]).toEqual([1, 0, 0, 0]);
    expect(s.repair(v, shop)).toBe('sound');
  });
  it('turns away whoever cannot pay, drives on or burns', () => {
    const v = wreck();
    expect(new Services([shop], purse(10, 10)).repair(v, shop)).toBe('poor');
    expect(new Services([shop], purse(1e6), () => true).repair(v, shop)).toBe('fire');
    v.speed = 8;
    expect(new Services([shop], purse(1e6)).repair(v, shop)).toBe('moving');
  });
});

describe('the bank', () => {
  it('keeps what the player would lose', () => {
    const p = purse(30000);
    expect(p.deposit()).toBe(30000);
    expect(p.withdraw(5000)).toBe(5000);
    expect(p.lose()).toBe(5000);
    expect([p.cash, p.bank]).toEqual([0, 25000]);
    expect(p.pay(25001)).toBe(false);
    expect(p.withdraw(50000)).toBe(25000);
  });
  it('is part of the saved game, and older games have an empty account', () => {
    const p = purse(1, 2), q = purse(0, 9);
    expect(q.import(p.export())).toBeNull();
    expect([q.cash, q.bank]).toEqual([1, 2]);
    expect(q.import('{"game":"gta-caba","version":1,"cash":7,"rides":3,"missions":{}}')).toBeNull();
    expect([q.cash, q.bank]).toEqual([7, 0]);
    expect(q.import(p.export().replace('"bank":2', '"bank":-2'))).toBeTruthy();
  });
  it('closes its counter to whoever walks away', () => {
    const s = new Services([shop, bank], purse(0));
    expect(s.near(51, 0, false)).toBe(bank);
    s.counter = bank;
    s.update(0.1, 52, 0);
    expect(s.counter).toBe(bank);
    s.update(0.1, 58, 0);
    expect(s.counter).toBeNull();
  });
});

describe('a new coat', () => {
  const blue = 7, red = 3, work = (s: Services) => { for (let t = 0; t < WORK + 0.1; t += 0.05) s.update(0.05, 2, 0); };
  it('is for every vehicle but taxis, buses and patrol cars', () => {
    const s = new Services([shop], purse(1e6));
    for (const kind of Object.keys(SPECS) as VehicleKind[]) {
      const no = s.paint({ kind, paint: 0, coat: null, burnt: 0, speed: 0 } as Vehicle, shop, blue);
      expect(no, kind).toBe(kind === 'taxi' || kind === 'colectivo' || kind === 'patrullero' ? 'never' : null);
    }
  });
  it('is paid once the work is done, and shows on the model without straightening it', () => {
    const p = purse(20000), s = new Services([shop], p), city = { height: () => 0 }, fleet = new Fleet(city as never), v = fleet.add(wreck()), bent = v.damage.health;
    const shade = () => { const c = (v.mesh.userData.near as BufferGeometry).attributes.color; let r = 0, b = 0; for (let i = 0; i < c.count; i++) { r += c.getX(i); b += c.getZ(i); } return b / r; };
    const before = shade();
    s.onPainted = (o, _, __, coat) => fleet.repaint(o, coat);
    expect(s.paint(v, shop, blue)).toBeNull();
    expect(p.cash).toBe(20000);
    work(s);
    expect([p.cash, v.coat, v.damage.health]).toEqual([2000, blue, bent]);
    expect(shade()).toBeGreaterThan(before * 1.3);
    expect(s.paint(v, shop, blue)).toBe('same');
    expect(s.paint(v, shop, red)).toBe('poor');
    fleet.repair(v);
    expect([v.coat, shade() > before * 1.3]).toEqual([blue, true]);
  });
  it('waits for burnt metal to be repaired', () => {
    const v = wreck(), s = new Services([shop], purse(1e6));
    v.burnt = 0.1;
    expect(s.paint(v, shop, blue)).toBe('burnt');
  });
});
