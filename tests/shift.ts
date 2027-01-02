import { Duty } from '../src/duty/duty';
import { DRIVES, gap, kerb, type Me, park, type Role } from '../src/duty/site';
import { Brigade } from '../src/fire/brigade';
import { Fires } from '../src/fire/fires';
import { go } from '../src/player/errand';
import { Progress } from '../src/save';
import { along } from '../src/vehicles/graph';
import { dice, town } from './town';

export const DT = 1 / 30;
/** A town with somebody on duty, 100 m from the place of a call. */
export async function shift(seed: number, role: Role) {
  const t = await town(seed, undefined, { cars: 20, people: 50, bikes: 4 }), random = dice(seed + 9), { city } = t;
  const fires = new Fires({ vehicles: () => t.fleet.all, props: city.props, shops: (x, z, r) => city.shops(x, z, r), height: () => 0 });
  const brigade = new Brigade(t.graph, t.fleet, t.traffic, city.stations, fires, { push: (x, z, r) => city.collision.push(x, z, r), height: () => 0, sight: () => true });
  const me: Me = { x: t.x, z: t.z, heading: 0, speed: 0, vehicle: null, driving: false, up: true, uses: false, sprays: false };
  const purse = new Progress(null), said: string[] = [];
  let aim = { x: 0, y: 0, z: 0 };
  const duty = new Duty({
    graph: t.graph, fleet: t.fleet, traffic: t.traffic, people: t.people, fires, ambulances: t.ambulances, random,
    push: (x, z, r) => t.people.push(x, z, r), height: () => 0, inside: (x, z) => city.inside(x, z), ready: (x, z, r) => city.ready(x, z, r),
    sight: (ax, az, bx, bz) => city.collision.sight(ax, 1.5, az, bx, 1.3, bz) === 1, address: (x, z) => city.net.address(x, z), aim: () => aim,
  }, purse, city.stations, city.police);
  duty.onSay = (s) => said.push(s);
  t.rescue.reserved = (w) => duty.cares(w);
  brigade.reserved = (x, z) => duty.owns(x, z);
  for (let n = 0; n < 5 / DT; n++) t.step(DT);
  const spots = t.graph.edges.filter((e) => e.drivable && e.length > 70 && e.road.cls !== 'service').map((edge) => ({ ...along(edge.pts, edge.length / 2, 0), edge, s: edge.length / 2 }));
  const at = spots.filter((p) => gap(p, t) > 60 && gap(p, t) < 130)[seed % 3], base = spots.filter((p) => gap(p, t) < 130 && p.edge !== at.edge && p.edge !== at.edge.twin && gap(p, at) > 45).sort((a, b) => gap(a, at) - gap(b, at)).map((p) => kerb({ ...t, push: t.people.push } as never, p.edge, p.s, DRIVES[role])).find((p) => p && gap(p, at) < 100)!;
  const van = park({ fleet: t.fleet } as never, DRIVES[role], 0, base);
  const drive = (on: boolean) => { me.vehicle = on ? van : null; me.driving = on; if (on) { van.driver = null; t.fleet.enter(van); } else t.fleet.leave(van); };
  const put = (x: number, z: number) => { if (me.vehicle) { van.x = x; van.z = z; van.vx = van.vz = van.speed = 0; } me.x = x; me.z = z; };
  const step = () => { if (me.vehicle) { me.x = van.x; me.z = van.z; me.heading = van.heading; } t.step(DT); fires.update(DT); brigade.update(DT, me.x, me.z); duty.update(DT, me); };
  const wait = (s: number, until: () => unknown = () => false) => { for (let n = 0; n < s / DT; n++) { if (until()) return true; step(); } return !!until(); };
  const feet = { x: 0, z: 0, heading: 0, speed: 0, phase: 0, stuck: 0, dodge: 0 };
  /** On foot, towards something, at a given speed. */
  const walk = (to: { x: number; z: number }, pace: number, close = 0.4) => {
    const d = gap(me, to);
    me.speed = 0;
    if (d < close) return;
    Object.assign(feet, { x: me.x, z: me.z });
    go(feet, [to.x, to.z], DT, pace, [(x, z, r) => city.collision.push(x, z, r), (x, z, r) => t.fleet.push(x, z, r)], random);
    Object.assign(me, { x: feet.x, z: feet.z, heading: feet.heading, speed: feet.speed });
  };
  const look = (p: { x: number; y: number; z: number }) => { aim = p; };
  drive(true);
  duty.start(role);
  return { ...t, fires, brigade, me, duty, purse, said, at, van, drive, put, step, wait, walk, look };
}
