import * as THREE from 'three';
import { Benchmark, pursuerCost } from './bench';
import { ChaseCamera } from './camera';
import { Duty, type Me as Worker, NAMES } from './duty/duty';
import { DutyView } from './duty/view';
import { Brigade } from './fire/brigade';
import { Fires } from './fire/fires';
import { Flames } from './fire/flames';
import { reach } from './fire/fuels';
import { Soot } from './fire/soot';
import { FireSound } from './fire/sound';
import { Input } from './input';
import { Display } from './interior/display';
import { Interior } from './interior/interior';
import { RearView } from './interior/mirror';
import cola from './missions/files/la-cola.json';
import entrega from './missions/files/la-entrega.json';
import quema from './missions/files/la-quema.json';
import { Law } from './law/law';
import { LawView } from './law/view';
import { type Me, Missions } from './missions/missions';
import type { Mission } from './missions/script';
import { MissionView } from './missions/view';
import { Eyes } from './player/eyes';
import { People, type Walker } from './player/people';
import { Blood, Rescue } from './player/rescue';
import { Figure, Player, RADIUS } from './player/player';
import { Seat } from './player/seat';
import { Progress } from './save';
import { bill, coatPrice, Services } from './services';
import { isNight } from './taxi/fare';
import { pesos } from './taxi/fare';
import { TaxiJob } from './taxi/job';
import { TaxiView } from './taxi/view';
import { Confirm } from './ui/confirm';
import { Gps } from './ui/gps';
import { CityMap } from './ui/map';
import { Menu } from './ui/menu';
import { ServiceView } from './ui/services';
import { Fleet, Vehicle } from './vehicles/fleet';
import { type BusStop, BusNetwork } from './vehicles/buses';
import { BUS, destination, occupants } from './vehicles/models';
import { touchCircle } from './vehicles/physics';
import { along, progress, StreetGraph } from './vehicles/graph';
import { Horns } from './vehicles/horn';
import { Ambulances } from './vehicles/ambulances';
import { COATS, paintable } from './vehicles/coats';
import { Cyclists } from './vehicles/cyclists';
import { URGENT } from './vehicles/specs';
import { Traffic } from './vehicles/traffic';
import { City } from './world/city';
import { Effects } from './world/effects';
import { EMIT, night, prepareMaterials, world } from './world/materials';
import { Life } from './world/life';
import { Picture, QUALITIES } from './world/picture';
import { Precipitation } from './world/precipitation';
import { Sky } from './world/sky';

const STEP = 1 / 120;
/** Share of the people who are out at this hour. An estimate. */
const nightlife = (h: number) => (h >= 7 && h < 21 ? 1 : h >= 21 ? 1 - ((h - 21) / 4) * 0.7 : h < 1 ? 0.475 - h * 0.175 : h < 5 ? 0.3 : 0.3 + ((h - 5) / 2) * 0.7);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function start(): Promise<void> {
  const city = await City.load(`${import.meta.env.BASE_URL}map/almagro`);
  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  prepareMaterials(renderer, renderer.capabilities.maxTextureSize >= 8192 ? 2048 : 1024);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.2, 900);
  const picture = new Picture(renderer, scene, camera);
  addEventListener('resize', () => picture.resize());

  const sky = new Sky(scene, renderer);
  const fleet = new Fleet(city);
  const graph = new StreetGraph(city.net);
  const network = new BusNetwork(city.buses, graph);
  const traffic = new Traffic(graph, fleet, Math.random, network);
  // Nobody appears or vanishes before the player's eyes.
  const view = new THREE.Frustum(), lens = new THREE.Matrix4(), spot = new THREE.Sphere(new THREE.Vector3(), 3);
  traffic.seen = (x, z) => {
    const p = camera.position;
    spot.center.set(x, 1, z);
    return Math.hypot(x - p.x, z - p.z) < 200 && view.intersectsSphere(spot) && city.collision.sight(p.x, p.y, p.z, x, 1.5, z) > 0.97;
  };
  const ambulances = new Ambulances(graph, fleet, traffic, city.index.hospitals);
  const effects = new Effects();
  const horns = new Horns();
  traffic.onHonk = (v, long) => { if (Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 140) horns.blow(v, long ? 0.8 : 0.28); life.noise(v.x, v.z, 9); };
  const { weather } = sky, falling = new Precipitation((x, z) => city.height(x, z));
  fleet.air = (speed) => ({ grip: weather.grip(speed), windX: weather.windX, windZ: weather.windZ });
  fleet.keepClear = (x, z) => missions.reserved(x, z) || duty.clear(x, z) || city.services.some((s) => s.kind === 'garage' && Math.hypot(s.x - x, s.z - z) < 7) || network.stops.some((s) => Math.abs(s.x - x) < 15 && Math.abs(s.z - z) < 15 && Math.hypot(s.x - x, s.z - z) < 15);
  const people = new People(graph);
  people.height = (x, z) => city.height(x, z);
  const { props } = city;
  const cyclists = new Cyclists(graph, fleet, traffic);
  cyclists.height = (x, z) => city.height(x, z);
  cyclists.onBell = (v) => { if (Math.hypot(v.x - camera.position.x, v.z - camera.position.z) < 60) horns.blow(v, 0); };
  cyclists.onOff = (c, thrown) => {
    const { v } = c, by = riding && !seat && riding !== v && riding.distance(v.x, v.z) < 2.5 ? riding : null, side = thrown ? 0 : 0.75;
    people.dismount(c.kind, c.tint, v.x + Math.sin(v.heading) * side, v.z - Math.cos(v.heading) * side, v.heading, thrown, by);
    if (!thrown) return;
    fleet.settle(v);
    if (fleet.all.has(v)) props.topple(v);
  };
  const life = new Life(graph, {
    height: (x, z) => city.height(x, z), push: (x, z, r) => city.collision.push(x, z, r), clear: (ax, az, bx, bz) => city.collision.sight(ax, 1.2, az, bx, 1.2, bz) === 1,
    trees: (x, z, r) => city.props.around(x, z, r).filter((p) => p.kind === 'tree'),
  });
  people.push = (x, z, r) => {
    const a = city.collision.push(x, z, r), b = props.push(x + (a?.[0] ?? 0), z + (a?.[1] ?? 0), r);
    return a && b ? [a[0] + b[0], a[1] + b[1]] : a ?? b;
  };
  people.struck = (x, z, r, vx, vz) => props.knock(x, z, r, vx, vz);
  // People on the ground, who takes them away, and who tells the police.
  const rescue = new Rescue(graph, fleet, traffic, ambulances, people, { push: (x, z, r) => city.collision.push(x, z, r), height: (x, z) => city.height(x, z) }), blood = new Blood((x, z) => city.height(x, z));
  rescue.onSend = (c) => { if (c.base) say(`Une ambulance arrive de : ${c.base.name}`, performance.now(), 4000); };
  const law = new Law(people, (ax, az, bx, bz) => city.collision.sight(ax, 1.6, az, bx, 1.2, bz) === 1), watch = new LawView(law, people);
  const mine = new WeakSet<Walker>();
  people.onHit = (w, _, by) => {
    if (!w.wound || !by || by !== riding || seat) return;
    mine.add(w);
    law.commit(w.wound.life <= 0 ? 'death' : 'hurt', w.x, w.z, by);
  };
  people.onDeath = (w) => { if (mine.has(w)) missions.death(); };
  law.onReport = (c, level) => {
    missions.report(level);
    say(`${{ fire: 'Incendie volontaire', hurt: 'Piéton renversé', death: 'Piéton tué', theft: 'Véhicule volé' }[c.deed]} : un témoin vous a signalé à la police`, performance.now(), 5000);
  };
  law.onCalm = () => say('La police ne vous cherche plus', performance.now(), 4000);
  props.onBreak = (p, x, y, z, speed) => {
    city.putOut(p);
    const soil = p.hold > 0, wood = p.kind === 'tree' || p.kind === 'post';
    if (p.stuff.glass) effects.shatter(x, y + 0.6, z, 26, 0.85);
    if (soil || wood) effects.shatter(x, 0.25, z, wood ? 22 : 9, wood ? 0.28 : 0.5);
    if (p.stuff.power && speed > 2) effects.shatter(x, y + 0.3, z, 0, 0, 14);
  };
  // Fire: what burns, how it looks and sounds, and who puts it out.
  const fires = new Fires({ vehicles: () => fleet.all, props, shops: (x, z, r) => city.shops(x, z, r), height: (x, z) => city.height(x, z) });
  const flames = new Flames(), soot = new Soot(), roar = new FireSound();
  const brigade = new Brigade(graph, fleet, traffic, city.stations, fires, {
    push: (x, z, r) => city.collision.push(x, z, r), height: (x, z) => city.height(x, z), sight: (ax, az, bx, bz) => city.collision.sight(ax, 1.2, az, bx, 1.2, bz) === 1,
  });
  const broke = props.onBreak;
  props.onBreak = (p, x, y, z, speed) => { broke(p, x, y, z, speed); if (p.stuff.power && speed > 2) fires.spark(x, z, 1.5); };
  city.onSignal = (x, z) => graph.addSignal(x, z);
  city.onZebra = (x, z) => graph.addZebra(x, z);
  picture.onChange = (_, q) => {
    sky.setShadow(q.shadow);
    city.detail = q.detail;
    traffic.target = q.cars;
    traffic.buses = Math.round(q.cars / 5);
    people.target = q.people;
    cyclists.target = q.bikes;
    life.density = q.effects ? 1 : 0.5;
    falling.density = q.effects ? 1 : 0.5;
    flames.density = q.effects ? 1 : 0.6;
  };
  const saved = new Progress();
  let puddle: ReturnType<Fires['pour']> | null = null, lastCar: Vehicle | null = null;
  /** Seen near the fire, and the car that waits around the corner with him. */
  const arson = (x: number, z: number) => law.commit('fire', x, z, lastCar && Math.hypot(lastCar.x - x, lastCar.z - z) < 70 ? lastCar : null);
  const missions: Missions = new Missions([entrega as Mission, cola as Mission, quema as Mission], graph, saved, {
    spawn: (kind, paint, at) => fleet.add(new Vehicle(kind, paint, at.x, at.z, at.angle)),
    free: (at, length) => [-0.5, 0, 0.5].every((k) => {
      const x = at.x + Math.cos(at.angle) * length * k, z = at.z + Math.sin(at.angle) * length * k;
      return !city.collision.push(x, z, 1) && Math.hypot(player.x - x, player.z - z) > 1.8 && [...fleet.all].every((v) => v.distance(x, z) > 1.5);
    }),
    release: (v, gone) => {
      if (v.driver) { traffic.forget(v, gone); if (!gone) return; }
      traffic.watched.delete(v);
      if (!gone || fires.burning(v)) return fleet.settle(v);
      if (v === riding) leave();
      fleet.remove(v);
    },
    has: (v) => fleet.all.has(v),
    send: (v, to) => traffic.depart(v, to.x, to.z),
    vehicles: () => fleet.all,
    pour: (v, x, z, litres) => {
      const d = Math.hypot(v.x - x, v.z - z) || 1, k = Math.max(0.3, v.distance(x, z)) * 0.8;
      puddle = fires.pour(x + ((v.x - x) / d) * k, z + ((v.z - z) / d) * k, litres, false, puddle);
      arson(x, z);
    },
    ignite: (v, x, z, seconds) => { fires.torch(fires.ofVehicle(v), x, z, seconds); arson(x, z); },
    flames: (v) => fires.burning(v)?.most ?? null,
    watched: (x, z) => brigade.engines.some((e) => Math.hypot(e.v.x - x, e.v.z - z) < 35 && city.collision.sight(e.v.x, 1.8, e.v.z, x, 1.2, z) === 1),
    alert: () => law.level,
    forget: (at) => { law.clear(); for (const s of at) fires.snuff(s.x, s.z, 45); },
    dusk: (hour) => { if (sky.hour >= 21.5 || sky.hour < 2) return; sky.hour = hour; say('Vous attendez la nuit', performance.now(), 3000); },
    post: (at, woman, tint) => people.post(at.x, at.z, at.angle, woman, tint),
    around: (w) => people.has(w),
    dismiss: (w) => people.dismiss(w),
    put: (at) => {
      if (riding) leave();
      // Next to whoever stands there.
      player.x = at.x - Math.sin(at.angle) * 1.6;
      player.z = at.z + Math.cos(at.angle) * 1.6;
      player.speed = 0;
      player.heading = chase.yaw = at.angle;
    },
    say: (t, ms) => say(t, performance.now(), ms),
  });
  missions.onDone = (m, pay, less) => say(MissionView.paid(m.title, pay, saved.cash, less), performance.now(), 9000);
  const services = new Services(city.services, saved, (v) => !!fires.burning(v)), counter = new ServiceView(services, saved);
  services.onRepaired = (v, at, price) => {
    fleet.repair(v);
    fires.mend(v);
    if (v === riding) { if (v.spec.leans) v.rig!.seat(rider.group); job.reseat(); }
    saved.save();
    say(`${at.name} : réparé pour ${pesos(price)}. En poche ${pesos(saved.cash)}, à la banque ${pesos(saved.bank)}`, performance.now(), 7000);
  };
  // The player as a firefighter, a paramedic or a police officer.
  const sights = new THREE.Vector3();
  const duty: Duty = new Duty({
    graph, fleet, traffic, people, fires, ambulances, random: Math.random,
    push: (x, z, r) => people.push(x, z, r), height: (x, z) => city.height(x, z), inside: (x, z) => city.inside(x, z), ready: (x, z, r) => city.ready(x, z, r),
    sight: (ax, az, bx, bz) => city.collision.sight(ax, 1.5, az, bx, 1.3, bz) === 1, address: (x, z) => city.net.address(x, z),
    // Along the look, from the player on: flames, or else the first wall or the ground.
    aim: () => {
      const d = camera.getWorldDirection(sights), p = camera.position, from = Math.hypot(player.x - p.x, player.z - p.z), flat = Math.hypot(d.x, d.z) || 1e-3;
      // Flames almost in line are what one aims at: the nearest ones within reach.
      const off = (o: { x: number; z: number }) => { const a = o.x - player.x, b = o.z - player.z; return Math.abs(Math.atan2(d.x * b - d.z * a, d.x * a + d.z * b)); };
      const far = (o: { x: number; z: number }) => Math.hypot(o.x - player.x, o.z - player.z);
      const aimed = fires.sources.filter((o) => far(o) < 17 && off(o) < 0.16 + 0.6 / Math.max(1, far(o))).sort((a, b) => far(a) - far(b))[0];
      if (aimed) return { x: aimed.x, y: city.height(aimed.x, aimed.z) + 0.8, z: aimed.z };
      let x = p.x, y = p.y, z = p.z;
      for (let l = from + 1.2; l < from + 18; l += 0.3) {
        [x, y, z] = [p.x + (d.x / flat) * l, p.y + (d.y / flat) * l, p.z + (d.z / flat) * l];
        if (y <= city.height(x, z) + 0.05 || city.collision.push(x, z, 0.05)) break;
      }
      return { x, y: Math.max(city.height(x, z), y), z };
    },
  }, saved, city.stations, city.police), service = new DutyView(duty);
  duty.onSay = (t, ms) => say(t, performance.now(), ms);
  duty.onDress = (f) => player.wear(f);
  duty.guilty = (w) => mine.has(w);
  brigade.reserved = (x, z) => duty.owns(x, z);
  rescue.reserved = (w) => duty.cares(w);
  services.onPainted = (v, at, price, coat) => {
    fleet.repaint(v, coat);
    if (v === riding) { if (v.spec.leans) v.rig!.seat(rider.group); job.reseat(); }
    saved.save();
    const less = law.disguise(v);
    say(`${at.name} : repeint en ${COATS[coat].name} pour ${pesos(price)}.${less ? (law.level ? ' L\'alerte baisse d\'un niveau.' : ' La police ne vous cherche plus.') : ''}`, performance.now(), 7000);
  };
  const errand = new MissionView(missions);
  const menu = new Menu(saved, missions);
  const job = new TaxiJob(graph, city.net, people, () => fleet.all, (x, z) => city.inside(x, z), Math.random, saved);
  job.onPaid = () => saved.save();
  const taxi = new TaxiView(job);
  const gps = new Gps(graph), confirm = new Confirm();
  const player = new Player();
  const rider = new Figure();
  const input = new Input(canvas);
  const chase = new ChaseCamera(camera);
  // Through the player's own eyes: key V. A passenger starts inside, whatever the view on foot.
  const eyes = new Eyes(), display = new Display(), rear = new RearView();
  let first = false, outside = false, interior: Interior | null = null;
  const inside = () => (seat ? !outside : first) && !bench;
  const plane = (near: number) => { if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); } };
  /** Puts the detailed cabin in place when it is looked at, and takes it away. */
  const furnish = () => {
    const v = riding, rig = v?.rig, host = rig && !seat ? rig.tilt : v && seat && v.kind === 'taxi' ? v.mesh : null, want = inside() && host;
    if (interior && (!want || interior.vehicle !== v || interior.host !== host)) { interior.dispose(); interior = null; }
    if (want && !interior) interior = new Interior(v!, host, rig && !seat ? rig.hull : v!.mesh, display, rear, !seat);
    // The plain panes of a bus hide what is outside; from the street they are needed.
    if (v && seat && v.kind !== 'taxi') for (const o of v.mesh.children) if (o.name === 'glass') o.userData.off = inside();
    player.figure.own(inside(), false);
    rider.own(inside(), inside());
    player.facing = inside() && !riding ? chase.yaw : null;
    plane(inside() ? 0.05 : 0.2);
  };
  const toggleView = () => {
    if (seat) { outside = !outside; chase.yaw = riding!.heading; return; }
    first = !first;
    if (riding) { if (!first) chase.yaw = riding.heading + eyes.yaw; eyes.rest(); } else eyes.rest(first ? Math.min(0.5, chase.pitch - 0.2) : 0);
    if (!first) chase.pitch = 0.24;
    eyes.zoom = 1;
    say(first ? 'Vue à la première personne' : 'Vue à la troisième personne');
  };
  const map = new CityMap(city, $('mini'), $('full'));
  map.posts = duty.posts.filter((p) => p.role !== 'medico'); // the hospitals are on the map already
  const beam = new THREE.SpotLight(0xffe9bd, 0, 75, 0.5, 0.85, 0.4);
  scene.add(city.group, fleet.group, traffic.group, people.group, cyclists.group, effects.group, falling.group, flames.group, brigade.group, life.group, taxi.group, errand.group, counter.group, service.group, rescue.group, blood.mesh, watch.group, props.group, player.figure.group, beam, beam.target);
  picture.set('haute');

  [player.x, player.z] = city.index.spawn;
  const street = city.net.nearest(player.x, player.z);
  chase.yaw = player.heading = street ? street.angle + Math.PI : 0;
  fleet.spawnShowcase(player.x, player.z);

  /** The vehicle the player is in: at the wheel, or on a passenger's seat. */
  let riding: Vehicle | null = null;
  let seat: Seat | null = null;
  let waiting: BusStop | null = null, waitedAt = 0, getOff = false, offer: Vehicle | null = null;
  let playing = false, planOpen = false, pedals = 0, shake = 0, note = '', noteUntil = 0, faint = 0;
  const say = (t: string, now = performance.now(), ms = 2500) => { note = t; noteUntil = now + ms; };

  job.onSay = (t, ms) => say(t, performance.now(), ms);
  job.onSeat = (w, side) => riding?.rig?.passenger(w && { side, top: w.tint[0], skin: w.tint[2], hair: w.tint[3] });

  /** The switch of the headlights; null leaves them to the light outside. */
  let lamps: boolean | null = null;
  const lampsOn = () => lamps ?? (night.value > 0.3 || weather.rain > 0.3);
  /** Is there somebody at the wheel? A taxi may wait at the kerb with its driver. */
  const taken = (v: Vehicle) => !!v.driver || (v.kind === 'taxi' && v.lit);
  /** Everybody in a vehicle the player steals is thrown out, and will tell the police. */
  const evict = (v: Vehicle) => {
    const crime = law.commit('theft', v.x, v.z, v), s = Math.sin(v.heading), c = Math.cos(v.heading), bus = v.kind === 'colectivo';
    // The crew of an ambulance or of a fire engine at work is already out.
    const out = URGENT.has(v.kind) && v.driver?.hold ? [] : occupants(v.kind, v.paint, v.line), free = (x: number, z: number) => !people.push(x, z, 0.28) && !fleet.push(x, z, 0.28);
    let n = 0;
    for (const o of out) {
      // Through the nearest door: in a bus all are on the pavement side.
      const i = o.driver ? 0 : n++, door = bus ? BUS.door[i % 2] + ((i >> 1) % 3 - 1) * 0.55 : o.x, apart = v.spec.width / 2 + 0.45 + (bus ? Math.floor(i / 6) * 0.6 : 0);
      const sides = bus ? [o.driver ? -1 : 1] : [Math.sign(o.z) || 1, -(Math.sign(o.z) || 1)];
      const at = (k: number): [number, number, number] => [v.x + c * door - s * k * apart, v.z + s * door + c * k * apart, v.heading + k * (Math.PI / 2)], k = sides.find((q) => free(at(q)[0], at(q)[1])) ?? sides[0], [x, z, a] = at(k);
      law.victim(crime, people.escape(x, z, a + (Math.random() - 0.5) * 0.5, undefined, [o.top, 0x1d2536, o.skin, o.hair]));
    }
    traffic.forget(v, true);
    fleet.occupy(v, false);
    say(out.length > 1 ? `Vous volez ce véhicule : ${out.length} personnes en descendent` : 'Vous volez ce véhicule : son conducteur en descend', performance.now(), 4500);
  };
  const enter = (v: Vehicle) => {
    if (taken(v)) evict(v);
    eyes.rest();
    riding = lastCar = v;
    lamps = null;
    const rig = fleet.enter(v);
    if (v.kind === 'taxi' && duty.role && !duty.busy) duty.stop();
    job.drive(v.kind === 'taxi' && !missions.busy && !duty.busy ? v : null);
    player.figure.group.visible = false;
    if (v.spec.leans) rig.seat(rider.group);
    const role = Duty.of(v);
    if (role) say(`${role === duty.role || missions.busy ? '' : `J : prendre son service ${NAMES[role]}. `}B : allumer ou éteindre le gyrophare`, performance.now(), 6000);
  };
  /** Takes a seat; somebody else drives. */
  const board = (v: Vehicle) => {
    if (v.kind === 'taxi') fleet.occupy(v, true); // one that waited empty at the kerb
    riding = v;
    seat = new Seat(v);
    getOff = outside = false;
    traffic.keep = v;
    player.figure.group.visible = false;
    if (v.driver) v.driver.hold = v.kind === 'taxi';
    if (v.driver?.bus) {
      v.driver.bus.dwell = Math.max(v.driver.bus.dwell, 2.5);
      say(`Ligne ${v.line} vers ${v.driver.bus.route.sign}. F pour demander l'arrêt.`, performance.now(), 6000);
    }
  };
  const leave = () => {
    if (!riding) return;
    interior?.dispose();
    interior = null;
    job.drive(null);
    const v = riding, c = Math.cos(v.heading), s = Math.sin(v.heading);
    const w = v.spec.width / 2 + RADIUS + 0.25, l = v.spec.length / 2 + RADIUS + 0.25;
    // A passenger gets out on the pavement side, the driver on their own side if there is room.
    const spots = (seat ? [[v.kind === 'colectivo' ? BUS.door[0] : -0.4, w], [-0.5, w], [0.5, -w], [-l, 0], [l, 0]] : [[0.5, -w], [0.5, w], [-l, 0], [l, 0]])
      .map(([a, b]) => [v.x + c * a - s * b, v.z + s * a + c * b]);
    const free = spots.find(([x, z]) => !city.collision.push(x, z, RADIUS) && !fleet.push(x, z, RADIUS)
      && city.collision.sight(v.x, 1, v.z, x, 1, z) === 1) ?? spots[0];
    if (seat) {
      for (const o of v.mesh.children) if (o.name === 'glass') o.userData.off = false;
      v.mesh.rotation.set(0, -v.heading, 0);
      traffic.keep = null;
      traffic.free(v);
      if (v.driver?.bus) v.driver.bus.dwell = Math.max(v.driver.bus.dwell, 2);
      chase.yaw = v.heading;
      seat = null;
    } else fleet.leave(v);
    riding = null;
    [player.x, player.z] = free;
    player.y = city.height(player.x, player.z);
    player.heading = v.heading;
    if (first) { chase.yaw = v.heading + (seat ? 0 : eyes.yaw); eyes.rest(); }
    player.speed = 0;
    player.figure.group.visible = true;
  };
  /** Asks whether to drive a taxi or to be driven. */
  const propose = (v: Vehicle | null) => {
    offer = v;
    $('choice').hidden = !v;
    if (v) $('drive').lastChild!.textContent = taken(v) ? ' Voler le taxi' : ' Conduire';
    if (v) document.exitPointerLock?.();
    if (v?.driver) v.driver.hold = true;
  };
  const answer = (drive: boolean) => {
    const v = offer;
    propose(null);
    if (!v) return;
    if (drive) { if (v.driver) v.driver.hold = false; enter(v); return; }
    board(v);
    togglePlan(true);
  };
  $('drive').addEventListener('click', () => answer(true));
  $('hail').addEventListener('click', () => answer(false));

  /** Nearest street point, so that nobody lands inside a building. */
  const travel = (x: number, z: number): boolean => {
    const hit = city.net.nearest(x, z, (r) => r.cls !== 'service');
    if (!hit || !city.inside(hit.x, hit.z)) return false;
    const at = riding ?? player;
    const size = riding ? riding.spec.length / 2 : RADIUS;
    // Slide along the street until no vehicle is in the way.
    const c = Math.cos(hit.angle), s = Math.sin(hit.angle);
    const slot = [0, 7, -7, 14, -14, 21, -21, 28, -28].map((d) => [hit.x + c * d, hit.z + s * d])
      .find(([px, pz]) => city.inside(px, pz) && [...fleet.all].every((v) => v === riding
        || Math.hypot(v.x - px, v.z - pz) > 30 || [-size, 0, size].every((o) => v.distance(px + c * o, pz + s * o) > 1.3)));
    [at.x, at.z] = slot ?? [hit.x, hit.z];
    at.heading = chase.yaw = hit.road.oneway === -1 ? hit.angle + Math.PI : hit.angle;
    at.speed = 0;
    return true;
  };
  const blazes = () => ({ fires: brigade.alarms, engines: brigade.engines.map((e) => e.v) });
  /** What the maps show on top: the mission, or the taxi and those who have work to give. */
  const marks = () => ({ gps: gps.goal && { way: gps.way, goal: gps.goal }, ...(missions.busy ? errand.overlay() : duty.busy ? service.overlay()! : { ...(taxi.overlay() ?? { way: [], goal: null, dots: [] }), jobs: errand.overlay().jobs }) });
  /** The place just clicked on the plan, on its street. */
  let pin: { x: number; z: number; name: string } | null = null;
  const drawPlan = () => {
    const at = riding ?? player;
    map.drawFull(at.x, at.z, at.heading, network.stops, { ...marks(), pin }, blazes());
  };
  /** What can be done with that place, or with the way already shown. */
  const showRoute = (outside = false) => {
    const fixed = seat?.vehicle.kind === 'taxi', busy = job.busy ? 'une course' : missions.busy ? 'une mission' : duty.busy ? 'une intervention' : '';
    $('route').hidden = fixed || (!pin && !gps.goal && !outside);
    $('route-name').textContent = outside ? 'Hors de la zone jouable' : pin ? pin.name : gps.goal ? `GPS : ${gps.goal.name}` : '';
    $('route-note').textContent = pin && busy ? `Pas de téléportation pendant ${busy}` : '';
    $('route-gps').hidden = !pin;
    $('route-jump').hidden = !pin || !!busy || !!seat;
    $('route-clear').hidden = !gps.goal;
  };
  const choose = (what: 'gps' | 'jump' | 'clear') => {
    if ($(`route-${what}`).hidden || $('route').hidden) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const p = pin;
    if (what === 'clear') { gps.clear(); showRoute(); drawPlan(); return; }
    if (!p) return;
    if (what === 'jump') { if (travel(p.x, p.z)) togglePlan(false); return; }
    if (!gps.set(p.x, p.z, p.name)) { $('route-note').textContent = 'Aucune rue praticable à proximité'; return; }
    togglePlan(false);
    say(`Itinéraire vers ${p.name}`, performance.now(), 4000);
  };
  for (const what of ['gps', 'jump', 'clear'] as const) $(`route-${what}`).addEventListener('click', () => choose(what));
  const togglePlan = (open: boolean) => {
    planOpen = open;
    pin = null;
    $('plan').hidden = !open;
    if (open) {
      document.exitPointerLock?.();
      $('order').textContent = seat?.vehicle.kind === 'taxi' ? 'Où allons-nous ? Cliquez sur votre destination.' : seat ? 'Vous êtes dans le colectivo. Cliquez sur un endroit pour régler le GPS.' : job.busy ? `Course en cours : ${job.trip!.name}. Cliquez sur un endroit pour régler le GPS.` : missions.busy ? `Mission en cours : ${missions.active!.title}. Cliquez sur un endroit pour régler le GPS.` : duty.job ? `Intervention en cours : ${duty.job.title.toLowerCase()}. Cliquez sur un endroit pour régler le GPS.` : 'Cliquez sur un endroit : itinéraire GPS ou téléportation.';
      showRoute();
      drawPlan();
    }
  };
  $('full').addEventListener('click', (e) => {
    const p = map.pick(e);
    if (seat?.vehicle.kind === 'taxi') {
      if (!traffic.hire(seat.vehicle, p.x, p.z)) return;
      say(`En route vers ${city.net.address(p.x, p.z)}`, performance.now(), 5000);
      togglePlan(false);
      return;
    }
    const hit = city.net.nearest(p.x, p.z, (r) => r.cls !== 'service');
    pin = hit && city.inside(hit.x, hit.z) ? { x: hit.x, z: hit.z, name: city.net.address(hit.x, hit.z) } : null;
    showRoute(!pin);
    drawPlan();
  });
  const self = (): Me & Worker => ({ x: (riding ?? player).x, z: (riding ?? player).z, heading: (riding ?? player).heading, speed: (riding ?? player).speed, sprays: (input.held('KeyE') || input.firing) && !planOpen, vehicle: riding, driving: !!riding && !seat, up: player.health > 0, uses: input.held('KeyE') && !planOpen });
  const decide = (yes: boolean) => { if (player.health > 0) missions.answer(yes); };
  for (const [id, yes] of [['yes', true], ['no', false], ['again', true], ['stop', false]] as const) $(id).addEventListener('click', (e) => { decide(yes); (e.currentTarget as HTMLElement).blur(); });
  const toggleMenu = (open: boolean) => {
    if (open) document.exitPointerLock?.();
    else (document.activeElement as HTMLElement | null)?.blur();
    planOpen = open;
    menu.show(open);
  };
  menu.onClose = () => toggleMenu(false);
  menu.onGiveUp = () => confirm.ask({
    text: `Abandonner la mission « ${missions.active?.title} » ? Elle sera à reprendre depuis le début.`, keep: 'Continuer la mission', quit: 'Abandonner',
    valid: () => menu.open && missions.busy, onQuit: () => { missions.quit(); toggleMenu(false); },
  });
  /** A client is on board: asks before doing what would end the ride. */
  const endRide = (then: () => void) => confirm.ask({
    text: `Abandonner la course vers ${job.trip!.name} ? Le client descendra sans payer.`, keep: 'Continuer la course', quit: 'Abandonner la course',
    valid: () => job.stage === 'ride' && !planOpen, onQuit: then,
  });
  /** The same for the service, in the middle of a call. */
  const endDuty = () => confirm.ask({
    text: `Abandonner l'intervention « ${duty.job!.title} » ? Elle ne sera pas payée, et votre service prend fin.`, keep: 'Continuer l\'intervention', quit: 'Abandonner',
    valid: () => duty.busy && !planOpen, onQuit: () => duty.toggle(self()),
  });
  menu.locked = () => missions.busy || job.busy || duty.busy;

  // Measure of the frame rate: same place, hour and weather each time.
  let bench: Benchmark | null = null, restore = () => {};
  const endBench = (failure?: string) => {
    const b = bench!;
    bench = null;
    if (!failure) b.pursuer = pursuerCost(player.x, player.z, (x, z, r) => city.collision.push(x, z, r), fleet.close);
    restore();
    const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    menu.measured(failure ? null : b.report({
      machine: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), browser: navigator.userAgent, date: new Date().toLocaleDateString('fr-FR'),
      screen: `${innerWidth} × ${innerHeight}`, pixels: `${String(devicePixelRatio).replace('.', ',')} pixel(s) par point`,
    }), failure ?? 'Copiez ce résultat et envoyez-le à Claude.');
    toggleMenu(true);
  };
  menu.onBench = () => {
    if (missions.busy || job.busy || duty.busy || seat || offer || player.health <= 0) return menu.measured(null, 'Terminez d\'abord ce que vous faites, et descendez du véhicule.');
    if (riding) leave();
    const was = { x: player.x, z: player.z, yaw: chase.yaw, hour: sky.hour, kind: weather.kind, quality: picture.quality, auto: picture.auto };
    restore = () => {
      Object.assign(player, { x: was.x, z: was.z, speed: 0, health: 1, down: 0 });
      chase.yaw = was.yaw;
      sky.hour = was.hour;
      weather.settle(was.kind);
      picture.set(was.quality);
      picture.auto = was.auto;
    };
    toggleMenu(false);
    picture.auto = false;
    weather.settle('beau');
    travel(85, -662);
    bench = new Benchmark([...QUALITIES], (q) => picture.set(q));
  };
  document.addEventListener('visibilitychange', () => { if (bench && document.hidden) endBench('Test interrompu : la fenêtre n\'était plus visible.'); });

  $('play').addEventListener('click', () => {
    playing = true;
    horns.start();
    $('start').hidden = true;
    $('hud').hidden = false;
    ($('play') as HTMLButtonElement).blur();
  });

  const ground = {
    push: (x: number, z: number, r: number): [number, number] | null => {
      props.shove(x, z, r, Math.cos(player.heading) * player.speed, Math.sin(player.heading) * player.speed, STEP);
      const a = people.push(x, z, r);
      let px = a?.[0] ?? 0, pz = a?.[1] ?? 0;
      const b = people.shove(x + px, z + pz, r, player.speed);
      if (b) { px += b[0]; pz += b[1]; }
      const c = fleet.push(x + px, z + pz, r);
      if (c) { px += c[0]; pz += c[1]; }
      return a || b || c ? [px, pz] : null;
    },
    height: (x: number, z: number) => city.height(x, z),
    allowed: (x: number, z: number) => city.ready(x, z) && city.inside(x, z),
  };

  // People among the vehicles: nobody is driven through, the player included.
  fleet.onStep = (near) => {
    people.contacts(near);
    const flying = props.items.some((o) => !o.body.asleep && o.body.speed > 1.5);
    if (flying) people.dodge();
    if (riding || !playing) return;
    const blow = flying && player.down < 1.2 ? props.knock(player.x, player.z, RADIUS, 0, 0) : null;
    if (blow && blow.speed > 1) player.knock(blow.vx, blow.vz, Math.max(2.6, blow.speed * 1.4));
    for (const v of near) {
      const c = touchCircle(player.x, player.z, RADIUS + 0.03, v);
      if (!c) continue;
      const ax = c.x - v.x, az = c.z - v.z, ux = v.vx - v.spin * az, uz = v.vz + v.spin * ax, hit = ux * c.nx + uz * c.nz;
      if (hit > 2 && player.down < 1.2) { player.knock(ux * 0.8, uz * 0.8, hit); v.vx -= ux * 0.06; v.vz -= uz * 0.06; }
    }
  };
  fleet.onCrash = (v, x, z, dv) => {
    effects.crash(x, 0.6, z, dv);
    life.noise(x, z, 30);
    fires.jolt(v, dv, x, z);
    if (v === riding && !seat) player.health = Math.max(0.02, player.health - Math.max(0, dv - 6) * 0.03);
    if (v === riding && !seat) job.shock(dv);
    missions.shock(v, dv);
    duty.shock(v, dv);
    if (v === riding) shake = Math.max(shake, Math.min(0.35, dv * 0.03));
  };
  fires.onLight = (f) => {
    const v = f.fuel.vehicle;
    if (v && v === riding) say(seat ? 'Le véhicule prend feu !' : 'Le moteur est en feu ! F pour descendre, vite', performance.now(), 6000);
  };
  fires.onChar = (f, level) => {
    const { vehicle: v, thing: t, stock } = f.fuel, was = Math.max(0, level - 1 / 8);
    if (v) fleet.char(v, f.from, level);
    else if (t) props.char(t, level, was, stock.melts);
  };
  fires.onEnd = (f) => flames.ended(f);
  fires.onBang = (x, y, z, what) => {
    roar.bang(x, y, z, what);
    if (what === 'glass') effects.shatter(x, y + 0.6, z, 18, 0.85);
    else flames.burst(x, y, z, what === 'tyre' ? 0.15 : what === 'fuel' ? 0.8 : 1);
  };
  brigade.onCall = (a) => say(`Incendie : ${city.net.address(a.x, a.z)}. Les bomberos partent de : ${a.station!.name}`, performance.now(), 6000);
  /** Streets that a fire cuts, and people who run from it. */
  let cutAt = 0;
  const alert = (now: number) => {
    if (now < cutAt) return;
    cutAt = now + 700;
    traffic.closed.clear();
    people.alarms = [];
    for (const s of fires.sources) {
      if (s.power < 60) continue;
      people.alarms.push({ x: s.x, z: s.z, r: Math.max(2.5, reach(s.power, 2.5)) + 1 });
      if (s.power < 300) continue;
      for (const e of graph.edges) {
        const a = graph.nodes[e.from], b = graph.nodes[e.to];
        if (Math.min(a.x, b.x) - 15 > s.x || Math.max(a.x, b.x) + 15 < s.x || Math.min(a.z, b.z) - 15 > s.z || Math.max(a.z, b.z) + 15 < s.z || traffic.closed.has(e)) continue;
        const p = along(e.pts, progress(e.pts, s.x, s.z), 0);
        if (Math.hypot(p.x - s.x, p.z - s.z) < e.road.width / 2 + 1.5) traffic.closed.add(e);
      }
    }
  };
  /** A driver brakes, then everybody gets out of a vehicle on fire. */
  const evacuate = () => {
    for (const f of fires.list) {
      const v = f.fuel.vehicle, d = v?.driver;
      if (!v || !d || v === riding) continue;
      d.hold = true;
      if (Math.abs(v.speed) > 0.6 && v.damage.health >= 0.15) continue;
      v.driver = null;
      v.speed = 0;
      v.siren = false;
      fleet.settle(v);
      const c = Math.cos(v.heading), s = Math.sin(v.heading), n = v.kind === 'bici' ? 0 : v.kind === 'colectivo' ? 9 : v.kind === 'autobomba' ? 3 : 1 + Math.round(Math.random());
      for (let i = 0; i < n; i++) {
        const side = v.kind === 'colectivo' ? 1 : i % 2 ? 1 : -1, u = v.kind === 'colectivo' ? (i % 2 ? BUS.door[0] : BUS.door[1]) + (i - n / 2) * 0.25 : 0.4, w = side * (v.spec.width / 2 + 0.45 + 0.3 * Math.floor(i / 2));
        people.escape(v.x + c * u - s * w, v.z + s * u + c * w, v.heading + side * (Math.PI / 2) + (Math.random() - 0.5));
      }
    }
  };
  /** Now and then a waste container burns somewhere in the area. How often is invented. */
  let mishap = 200 + Math.random() * 200;
  const mischief = (dt: number, x: number, z: number) => {
    if ((mishap -= dt) > 0) return;
    mishap = 20;
    if (fires.list.length) return;
    const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 80;
    for (const f of fires.around(x + Math.cos(a) * r, z + Math.sin(a) * r, 25)) if (f.thing?.kind === 'dump' && fires.light(f)) { mishap = 300 + Math.random() * 300; return; }
  };
  let strain = 0;
  /** What the fire does to the player: burns, and an engine pushed too hard once it is broken. */
  const scald = (dt: number) => {
    const at = riding ?? player, f = riding && fires.burning(riding);
    const q = fires.flux(at.x, at.z, riding ?? undefined) * ((riding && !riding.spec.leans) || (!riding && duty.role === 'bombero') ? 0.35 : 1) + (f ? 40 * Math.min(1, Math.max(0, f.most - 0.05) * 3) : 0);
    if (q > 3.5 && player.health > 0) player.health = Math.max(0, player.health - (q - 3.5) * 0.011 * dt);
    const v = riding && !seat ? riding : null, weak = v ? 0.33 - v.damage.health : 0;
    if (!v || weak <= 0 || v.kind === 'bici' || f) { strain = Math.max(0, strain - dt * 0.2); return; }
    strain += dt * (0.3 + weak * 2) * Math.min(1, Math.abs(v.speed) / 4 + Math.abs(v.pull) / 5);
    if (strain > 13) { strain = 0; fires.smoulder(v, 1); }
  };
  const last2 = new Map<number, [number, number]>();
  /** Tyre marks and smoke of the vehicles around. */
  const traces = (dt: number) => {
    for (const v of fleet.close) {
      const h = v.damage.health;
      if (h < 0.45 && !v.burnt && Math.random() < dt * (h < 0.25 ? 16 : 7)) {
        const f = v.spec.length / 2 - 0.5;
        effects.smoke(v.x + Math.cos(v.heading) * f, Math.min(1.2, v.spec.height * 0.6), v.z + Math.sin(v.heading) * f, h);
      }
      const on = v.skid > 0.25 && Math.hypot(v.vx, v.vz) > 2;
      for (const side of v.spec.leans ? [0] : [-1, 1]) {
        const k = v.id * 4 + side + 1, c = Math.cos(v.heading), s = Math.sin(v.heading), b = -v.spec.wheelbase / 2, w = side * (v.spec.width / 2 - 0.12);
        const p: [number, number] = [v.x + c * b - s * w, v.z + s * b + c * w], q = last2.get(k);
        if (on && q) effects.skid(q[0], q[1], p[0], p[1], v.spec.mass > 5000 ? 0.28 : v.spec.leans ? 0.07 : 0.18, city.height(p[0], p[1]));
        if (on) last2.set(k, p); else last2.delete(k);
      }
    }
  };
  /** Too much for one body: wakes up in front of the nearest hospital with an emergency ward. */
  const revive = (now: number) => {
    if (riding) leave();
    player.health = 1;
    player.down = 0;
    services.counter = services.booth = null;
    const lost = saved.lose();
    saved.save();
    const at = riding ?? player, h = ambulances.closest(at.x, at.z);
    if (!h) return;
    travel(...(h.gate ?? [h.x, h.z] as [number, number]));
    say(`Vous reprenez connaissance devant : ${h.name}.${lost ? ` Les ${pesos(lost)} que vous aviez en poche ont disparu.` : ''}`, now, 8000);
  };
  /** Bus waiting with its doors open, close enough to step in. */
  const openBus = (): Vehicle | null => traffic.cars.find((v) => v.driver?.bus?.open && v.distance(player.x, player.z) < 3.4
    && Math.hypot(v.driver.bus.route.calls[v.driver.bus.call].stop.x - player.x, v.driver.bus.route.calls[v.driver.bus.call].stop.z - player.z) < 14) ?? null;
  const signs = new Map<Vehicle, THREE.Mesh>();

  let acc = 0, hudAt = 0, vehicleY = 0;
  const frame = (dt: number, now: number) => {
    const at = riding ?? player;
    city.update(at.x, at.z);
    fleet.update(at.x, at.z);
    props.update(at.x, at.z, fleet.all);
    props.wind = [weather.windX * 0.3, weather.windZ * 0.3];

    if (playing && !bench && !menu.open && input.hit('KeyM')) togglePlan(!planOpen);
    if (playing && !bench && (menu.open || !planOpen) && input.hit('KeyP')) toggleMenu(!menu.open);
    confirm.update((c) => input.hit(c));
    if (planOpen && !menu.open) {
      if (input.hit('Digit1') || input.hit('Numpad1')) choose('gps');
      else if (input.hit('Digit2') || input.hit('Numpad2')) choose('jump');
      else if (input.hit('Digit3') || input.hit('Numpad3')) choose('clear');
    }
    if (offer) {
      if (input.hit('Digit1') || input.hit('Numpad1')) answer(true);
      else if (input.hit('Digit2') || input.hit('Numpad2')) answer(false);
      else if (input.hit('Escape') || offer.distance(player.x, player.z) > 4) { traffic.free(offer); propose(null); }
    }
    if (bench) { chase.look(0, 0, 0); chase.yaw += dt * 0.3; sky.hour = 18; say(`Test de fluidité : ${Math.round(bench.share * 100)} %`, now); }
    if (playing && !planOpen && !bench) {
      if (input.hit('KeyE') && !offer) {
        const s = missions.near || missions.talking ? null : services.near(at.x, at.z, !!riding && !seat);
        if (services.counter) counter.open(null);
        else if (services.booth) counter.show(null);
        else if (!missions.busy && !missions.talking && duty.press(self())) { /* done */ }
        else if (duty.busy && missions.near) say('Finissez d\'abord votre intervention', now, 3000);
        else if (!s || seat || services.job) missions.next(self());
        else if (s.kind === 'bank') counter.open(s);
        else {
          const no = services.repair(riding!, s);
          say(no === 'fire' ? 'Le véhicule est en feu : pas question de le rentrer' : no === 'sound' ? 'Rien à réparer' : no === 'moving' ? 'Arrêtez-vous pour faire réparer'
            : no === 'poor' ? `Il faut ${pesos(bill(riding!))} : vous avez ${pesos(saved.cash)} en poche et ${pesos(saved.bank)} à la banque` : `${s.name} : réparation en cours`, now, no ? 4000 : 2500);
        }
      }
      if (input.hit('KeyN') && riding && !seat && !services.job && !missions.talking && !missions.asks && missions.phase !== 'failed') {
        const s = services.near(at.x, at.z, true), no = s && services.refuses(riding);
        if (services.booth) counter.show(null);
        else if (no) say(no === 'never' ? 'Un taxi ou un colectivo garde les couleurs de son métier' : no === 'fire' ? 'Le véhicule est en feu : pas question de le rentrer' : no === 'burnt' ? 'La tôle a brûlé : faites d\'abord réparer' : 'Arrêtez-vous pour faire repeindre', now, 4000);
        else if (s) counter.show({ v: riding, at: s }, law.disguisable);
      }
      if (services.booth) {
        COATS.forEach((_, i) => { if (input.hit(`Digit${i + 1}`) || input.hit(`Numpad${i + 1}`)) counter.spray(i); });
        if (input.hit('Escape')) counter.show(null);
      }
      if (services.counter) {
        if (input.hit('Digit1') || input.hit('Numpad1')) counter.choose(1);
        else if (input.hit('Digit2') || input.hit('Numpad2')) counter.choose(2);
        else if (input.hit('Digit3') || input.hit('Numpad3')) counter.choose(3);
        else if (input.hit('Escape')) counter.open(null);
      }
      if (input.hit('KeyL') && riding && !seat) { lamps = !lampsOn(); say(lamps ? 'Phares allumés' : 'Phares éteints', now); }
      if (missions.asks || missions.phase === 'failed') { if (input.hit('Digit1') || input.hit('Numpad1')) decide(true); else if (input.hit('Digit2') || input.hit('Numpad2')) decide(false); }
      if (missions.busy && (input.hit('KeyT') || input.hit('KeyC'))) say('Pas pendant une mission', now);
      if (input.hit('KeyT')) sky.hour += 2;
      if (input.hit('KeyR') && job.taxi) { if (job.stage === 'ride') endRide(() => job.toggle()); else job.toggle(); }
      if (input.hit('KeyJ') && !missions.talking && !offer) { if (missions.busy) say('Pas pendant une mission', now); else if (duty.busy) endDuty(); else duty.toggle(self()); }
      if (input.hit('KeyC')) {
        weather.cycle();
        say(`Météo : ${weather.label.toLowerCase()}`, now);
      }
      if (input.hit('KeyG')) {
        picture.auto = false;
        picture.set(QUALITIES[(QUALITIES.indexOf(picture.quality) + 1) % QUALITIES.length]);
        say(`Qualité d'image : ${picture.quality}`, now);
      }
      if (riding && URGENT.has(riding.kind) && !seat && input.hit('KeyB')) riding.siren = !riding.siren;
      if (!missions.talking && !services.job && !services.counter && !services.booth && input.hit('KeyF') && player.down <= 0) {
        if (duty.job?.busy) say(duty.role === 'bombero' ? 'Rangez d\'abord la lance, à l\'arrière du camion' : 'Chargez d\'abord le brancard, à l\'arrière de l\'ambulance', now, 3500);
        else if (!riding) {
          const bus2 = openBus(), v = bus2 ?? fleet.nearest(player.x, player.z, 2.4);
          if (bus2) board(bus2);
          else if (offer) { traffic.free(offer); propose(null); }
          else if (v?.kind === 'taxi' && !missions.busy && v.damage.health > 0.15) propose(v);
          else if (v) enter(v);
        } else if (seat) {
          const bus2 = seat.vehicle.driver?.bus;
          if (bus2 && !bus2.open) { getOff = true; say('Arrêt demandé', now); }
          else if (Math.abs(riding.speed) < 1.5) leave();
          else if (seat.vehicle.driver) { seat.vehicle.driver.hold = true; getOff = true; say('Le taxi s\'arrête', now); }
        } else if (Math.abs(riding.speed) < 4) { if (job.stage === 'ride') endRide(() => { if (Math.abs(riding?.speed ?? 0) < 4) leave(); else say('Ralentissez pour descendre'); }); else leave(); }
        else say('Ralentissez pour descendre', now);
      }
      if (input.hit('KeyV')) toggleView();
      const look = input.look();
      if (seat && !outside) seat.look(look.dx, look.dy);
      else if (first && !seat) eyes.look(look.dx, look.dy, look.wheel, riding ? null : (a) => { chase.yaw += a; });
      else chase.look(look.dx, look.dy, look.wheel);
      if (inside() && !riding) player.facing = chase.yaw;
      const laden = !!duty.job?.busy, still = missions.talking || service.away || !!services.job || !!services.counter || !!services.booth; // one listens standing
      const fwd = still ? 0 : input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
      const side = still ? 0 : input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
      const jump = input.hit('Space') && !still && !laden;
      const c = Math.cos(chase.yaw), s = Math.sin(chase.yaw), n = Math.hypot(fwd, side) || 1;
      acc = Math.min(acc + dt, 0.1);
      for (let k = 0; acc >= STEP; acc -= STEP, k++) {
        fleet.simulate(riding && !seat ? { throttle: fwd, steer: side, handbrake: input.held('Space') || !!services.job || !!services.booth } : null, STEP);
        if (!riding) player.step({ x: (c * fwd - s * side) / n, z: (s * fwd + c * side) / n }, input.held('ShiftLeft', 'ShiftRight') && !laden, jump && k === 0, ground, STEP);
      }
      if (!seat && !city.inside(at.x + Math.cos(at.heading) * 6, at.z + Math.sin(at.heading) * 6)) say('Limite de la zone : la suite de la ville viendra plus tard', now);
    }
    // The horn sounds as long as the key is down; those in front hurry.
    const horn = playing && !planOpen && riding && !seat && player.health > 0 && (input.held('KeyH') || input.hit('KeyH')) ? riding : null;
    horns.hold(horn);
    if (horn) { traffic.honk(horn); life.noise(horn.x, horn.z, 16); }
    input.endFrame();
    if (!planOpen) traces(dt);
    if (playing && !planOpen) scald(dt);
    if (player.health <= 0 && !faint) { faint = now + 2200; duty.faint(); }
    if (faint && now > faint) { faint = 0; revive(now); }
    if (playing && !riding) {
      const stop = network.nearest(player.x, player.z, 9);
      if (stop !== waiting) { waiting = stop; waitedAt = now; }
      if (stop && now - waitedAt > 1500) { traffic.summon(stop, player.x, player.z); waitedAt = now + 4000; }
    }
    if (seat) {
      const v = seat.vehicle, d = v.driver, b = d?.bus;
      if (b?.open && getOff) { const at2 = b.route.calls[b.call].stop; leave(); say(`Arrêt ${at2.name}`, now, 4000); }
      else if (b && !d.way.length && d.edge.length - d.s < 24) { leave(); say('Le colectivo quitte la zone : terminus pour vous', now, 5000); }
      else if (!b && getOff && Math.abs(v.speed) < 0.3) leave();
      else if (d?.arrived) say(`Vous êtes arrivé : ${city.net.address(v.x, v.z)}. F pour descendre, M pour repartir.`, now, 500);
      else if ((v.kind === 'colectivo' && !d) || v.damage.health < 0.15) { leave(); say('Le véhicule est hors service', now); }
    }
    // The destination in lit letters, on the buses one can read.
    for (const v of traffic.cars) {
      const near = v.driver?.bus && Math.hypot(v.x - at.x, v.z - at.z) < 70;
      if (near && !signs.has(v)) { const m = destination(v.driver!.bus!.route.sign); signs.set(v, m); v.mesh.add(m); }
    }
    for (const [v, m] of signs) if (!fleet.all.has(v) || Math.hypot(v.x - at.x, v.z - at.z) > 90) { v.mesh.remove(m); m.geometry.dispose(); const k = m.material as THREE.MeshStandardMaterial; k.map?.dispose(); k.dispose(); signs.delete(v); }
    if (!planOpen && city.ready(at.x, at.z, 60)) {
      const me = { x: at.x, z: at.z, r: riding ? 1 : RADIUS };
      traffic.pace = 1 - 0.2 * weather.wet;
      people.rain = weather.rain;
      fires.wind = { x: weather.windX, z: weather.windZ };
      fires.rain = weather.rain;
      fires.update(dt);
      fires.forget(at.x, at.z, 420);
      if (!missions.busy && !bench && duty.role !== 'bombero') mischief(dt, at.x, at.z);
      alert(now);
      evacuate();
      const around = [...people.obstacles(), ...props.obstacles(), ...fires.obstacles(), ...brigade.people(), ...rescue.crews(), ...(riding ? [] : [me])];
      view.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      traffic.update(dt, sky.time, at.x, at.z, around);
      cyclists.out = (0.35 + 0.65 * sky.day) * (1 - 0.6 * weather.rain);
      cyclists.update(dt, sky.time, at.x, at.z, around);
      brigade.update(dt, at.x, at.z);
      ambulances.update(dt, at.x, at.z);
      rescue.update(dt, at.x, at.z);
      blood.update(dt, people.wounded(), weather.rain);
      law.day = sky.day;
      law.update(dt, { x: at.x, z: at.z, vehicle: riding });
      people.out = nightlife(sky.hour);
      people.time = sky.time;
      people.mirror = interior && interior.vehicle.kind !== 'bici' ? interior.vehicle : null;
      people.update(dt, at.x, at.z, riding ? null : me, fleet.close, [...traffic.cars, ...cyclists.list.map((c) => c.v), ...(riding ? [riding] : [])]);
      life.update(dt, at.x, at.z, people.everybody(), riding ? null : player, fleet.close);
      job.update(dt, sky.hour);
      if (playing && !bench) {
        missions.update(dt, self());
        if (missions.busy) duty.stop(); else duty.update(dt, self());
        services.update(dt, at.x, at.z);
      }
      if (playing && !bench && gps.update(dt, at, !!riding)) say('GPS : vous êtes arrivé', now, 4000);
    }

    furnish();
    if (seat) {
      beam.intensity = 0;
      if (outside) { const v = seat.vehicle; chase.update(dt, v.x, city.height(v.x, v.z), v.z, v.spec.camera.distance, v.spec.camera.height * 0.62, v, city.collision); } else seat.update(camera, dt);
    } else if (riding?.rig) {
      const v = riding;
      vehicleY += (city.height(v.x, v.z) - vehicleY) * Math.min(1, dt * 12);
      v.place(vehicleY);
      v.rig!.update(v.speed, v.steer, v.pull, v.sway, input.held('Space') && v.skid > 0.2, dt);
      if (v.spec.leans) {
        pedals += v.speed * dt * 1.6;
        rider.ride(v.kind === 'bici' ? pedals : null);
      }
      const cx = Math.cos(v.heading), cz = Math.sin(v.heading), f = v.spec.length / 2;
      beam.intensity = lampsOn() ? 4 + 21 * night.value : 0;
      beam.position.set(v.x + cx * f, vehicleY + 0.8, v.z + cz * f);
      beam.target.position.set(v.x + cx * (f + 14), vehicleY, v.z + cz * (f + 14));
      if (v.damage.dents.some((d) => d.x > v.spec.length * 0.3 && d.depth > 0.2)) beam.intensity *= 0.35;
      if (interior) { eyes.drive(camera, dt, interior.host, interior.cab.eye, interior.cab.rest, v, v.spec.leans); chase.yaw = v.heading + eyes.yaw; }
      else chase.update(dt, v.x, vehicleY, v.z, v.spec.camera.distance, v.spec.camera.height * 0.62, v, city.collision);
    } else {
      beam.intensity = 0;
      player.draw();
      duty.job?.draw(dt, self());
      if (inside()) eyes.walk(camera, player, chase.yaw); else chase.update(dt, player.x, player.y, player.z, 4.2, 1.55, null, city.collision);
    }
    if (shake > 0.002) {
      camera.position.y += Math.sin(now * 0.09) * shake;
      shake *= Math.exp(-dt * 9);
    }

    taxi.update(dt);
    errand.update(dt, at.x, at.z, player.figure, input.held('KeyE'));
    watch.update(dt);
    service.update(dt, at.x, at.z, (x, z) => city.height(x, z));
    counter.update(at.x, at.z, (x, z) => city.height(x, z));
    sky.update(planOpen ? 0 : dt, riding ? new THREE.Vector3(riding.x, 0, riding.z) : player.figure.group.position);
    if (riding) {
      const e = world.uEmit.value, on = lampsOn(), stops = !seat && riding.pull * riding.speed < -12 ? 2.2 : 0;
      e[EMIT.ownHead].setRGB(1, 0.94, 0.82).multiplyScalar(on ? Math.max(1.6, 3.1 * night.value) : 0.02);
      e[EMIT.ownTail].setRGB(1, 0.03, 0.02).multiplyScalar((on ? Math.max(0.8, 2 * night.value) : 0.03) + stops);
    }
    if (playing && !planOpen) map.drawMini(at.x, at.z, player.facing ?? at.heading, interior ? at.heading : chase.yaw, riding ? 0.75 : 1.2, marks(), blazes());
    if (now > hudAt) {
      hudAt = now + 120;
      $('street').textContent = city.net.address(at.x, at.z);
      $('hood').textContent = `${city.index.name}, Buenos Aires`;
      const h = Math.floor(sky.hour), m = Math.floor((sky.hour % 1) * 60);
      $('clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      $('weather').textContent = `${weather.label}, ${Math.round(weather.temperature(sky.hour))} °C`;
      $('wind').textContent = `Vent ${weather.origin} ${Math.round(weather.wind * 3.6)} km/h`;
      $('ride').hidden = !riding;
      $('gps').hidden = !gps.goal;
      if (gps.goal) {
        $('gps-left').textContent = `GPS : ${gps.left >= 1000 ? `${(gps.left / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(gps.left / 10) * 10} m`}${gps.way.length ? '' : ' à vol d\'oiseau'}`;
        $('gps-name').textContent = gps.goal.name;
      }
      taxi.hud(isNight(sky.hour));
      errand.hud(at.x, at.z);
      watch.hud();
      service.hud(at.x, at.z);
      if (riding) {
        $('dial').hidden = !!seat;
        $('speed').textContent = String(Math.round(Math.abs(riding.speed) * 3.6));
        const b = riding.driver?.bus, next = b?.route.calls[b.call];
        if (b && now > noteUntil) note = `Ligne ${riding.line}${next ? `, ${b.open ? 'arrêt' : 'prochain arrêt'} ${next.stop.name}` : ''}${getOff ? ' (demandé)' : ''}`;
        $('kind').textContent = b ? '' : riding.damage.health <= 0 ? `${riding.spec.label} : moteur hors service` : riding.line ? `Colectivo ${riding.line}` : riding.spec.label;
        ($('wear') as HTMLMeterElement).value = riding.damage.health;
      }
      ($('health') as HTMLMeterElement).value = player.health;
      $('health').hidden = player.health > 0.995;
      const close = riding ? null : fleet.nearest(player.x, player.z, 2.4), bus2 = riding ? null : openBus();
      const coming = waiting && !riding && traffic.cars.filter((v) => v.driver?.bus?.route.calls.some((c, i) => c.stop === waiting && i >= v.driver!.bus!.call))
        .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0];
      const stop = seat || services.job || services.booth ? null : services.near(at.x, at.z, !!riding), cost = stop && riding ? bill(riding) : 0;
      $('hint').textContent = now < noteUntil || riding?.driver?.bus ? note : riding ? (stop ? `${stop.name}. ${cost ? `E : réparer, ${pesos(cost)}` : 'Rien à réparer'}${paintable(riding.kind) && !riding.burnt ? `. N : repeindre, ${pesos(coatPrice(riding))}${law.disguisable ? ' (l\'alerte baissera)' : ''}` : ''}` : '') : offer || missions.talking || services.counter ? '' : missions.act ?? (missions.busy ? null : duty.act) ?? (missions.near ? `E : parler à ${missions.name(missions.busy ? missions.near : missions.list.find((m) => m.id === missions.near)!.contact, missions.list.find((m) => m.id === missions.near) ?? missions.active)}` : stop ? `E : ${stop.name}, déposer ou retirer de l'argent` : bus2 ? `F : monter dans le ${bus2.line} vers ${bus2.driver!.bus!.route.sign}` : close && !duty.job?.busy ? `F : ${close.line ? `conduire le colectivo ${close.line}` : close.spec.label.toLowerCase()}`
        : waiting ? `Arrêt ${waiting.name}, lignes ${waiting.lines.join(', ')}${coming ? `. Le ${coming.line} est à ${Math.round(Math.hypot(coming.x - at.x, coming.z - at.z))} m` : ''}` : '');
      const play = $<HTMLButtonElement>('play');
      if (play.disabled && city.ready(at.x, at.z, 120)) {
        play.disabled = false;
        play.textContent = 'Jouer';
        play.focus();
      }
    }
    effects.wind.x = weather.windX;
    effects.wind.z = weather.windZ;
    falling.update(planOpen ? 0 : dt, weather, sky.day, sky.flash, camera, picture.height, riding);
    effects.update(dt, picture.height);
    const jet = duty.job?.jet, jets = jet ? [...brigade.jets, jet] : brigade.jets;
    flames.update(planOpen ? 0 : dt, fires, jets, camera);
    soot.update(dt, fires, at.x, at.z);
    horns.update(camera);
    roar.update(dt, horns.output, fires, jets, [...fleet.all].filter((v) => v.siren && v.damage.health > 0.15), camera.position.x, camera.position.z);
    if (interior) {
      const v = interior.vehicle, e = interior.cab.eye, c = Math.cos(v.heading), s = Math.sin(v.heading), h = interior.host;
      interior.update(planOpen ? 0 : dt, seat ? night.value > 0.3 : lampsOn(), weather.rain, sky.day * (1 - 0.45 * weather.gloom));
      display.update(dt, () => ({
        mini: $<HTMLCanvasElement>('mini'), street: $('street').textContent ?? '', clock: $('clock').textContent ?? '', degrees: `${Math.round(weather.temperature(sky.hour))} °C`, speed: Math.abs(v.speed) * 3.6,
        trip: v.ran / 1000, meter: v.kind === 'taxi' && !seat && job.meter ? String(Math.round(job.meter.total)) : !seat && job.taxi && !job.on ? 'FUERA' : seat ? 'OCUPADO' : 'LIBRE',
        alarms: [...(fires.burning(v) ? ['¡FUEGO!'] : []), ...(v.damage.health <= 0 ? ['MOTOR PARADO'] : v.damage.health < 0.35 ? ['MOTOR'] : [])],
      }));
      if (v.kind !== 'bici') rear.render(renderer, scene, [h, falling.group], v.x + c * e[0], h.getWorldPosition(new THREE.Vector3()).y + Math.min(1.6, e[1]), v.z + s * e[0], v.heading, picture.quality === 'haute' ? 3 : 4, () => { const undo = [city.thin(v.x, v.z), fleet.thin(v.x, v.z, 110), people.thin()]; return () => undo.forEach((f) => f()); });
    }
    picture.render(dt);
  };

  let last = performance.now(), spent = 0;
  renderer.setAnimationLoop((now) => {
    const gap = Math.max(0, now - last), began = performance.now();
    if (bench && city.ready(player.x, player.z, 200) && !city.busy) bench.tick(gap, spent);
    if (bench?.done) endBench();
    frame(Math.min(0.1, gap / 1000), now);
    spent = performance.now() - began;
    last = now;
  });

  // For automated checks and for the browser console.
  Object.assign(window, { game: { city, fleet, traffic, cyclists, ambulances, people, graph, network, effects, fires, flames, soot, brigade, picture, weather, life, camera, player, board, get seat() { return seat; }, job, missions, duty, law, rescue, blood, saved, menu, gps, confirm, services, counter, horns, sky, chase, eyes, rear, toggleView, get interior() { return interior; }, renderer, travel, enter, leave, get riding() { return riding; } } });
}

start().catch((e) => {
  console.error(e);
  const b = $<HTMLButtonElement>('play');
  b.textContent = 'Le chargement a échoué. Rechargez la page.';
});
