import * as THREE from 'three';
import { ChaseCamera } from './camera';
import { Input } from './input';
import { People } from './player/people';
import { Figure, Player, RADIUS } from './player/player';
import { CityMap } from './ui/map';
import { Fleet, type Vehicle } from './vehicles/fleet';
import { StreetGraph } from './vehicles/graph';
import { Traffic } from './vehicles/traffic';
import { City } from './world/city';
import { night, prepareMaterials } from './world/materials';
import { Picture, QUALITIES } from './world/picture';
import { Sky } from './world/sky';

const STEP = 1 / 120;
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
  const traffic = new Traffic(graph, fleet);
  const people = new People(graph);
  people.height = (x, z) => city.height(x, z);
  people.push = (x, z, r) => city.collision.push(x, z, r);
  city.onSignal = (x, z) => graph.addSignal(x, z);
  picture.onChange = (_, q) => {
    sky.setShadow(q.shadow);
    city.detail = q.detail;
    traffic.target = q.cars;
    people.target = q.people;
  };
  const player = new Player();
  const rider = new Figure();
  const input = new Input(canvas);
  const chase = new ChaseCamera(camera);
  const map = new CityMap(city, $('mini'), $('full'));
  const beam = new THREE.SpotLight(0xffe9bd, 0, 70, 0.5, 0.7, 1.3);
  scene.add(city.group, fleet.group, traffic.group, people.group, player.figure.group, beam, beam.target);
  picture.set('haute');

  [player.x, player.z] = city.index.spawn;
  const street = city.net.nearest(player.x, player.z);
  chase.yaw = player.heading = street ? street.angle + Math.PI : 0;
  fleet.spawnShowcase(player.x, player.z);

  let riding: Vehicle | null = null;
  let playing = false, planOpen = false, pedals = 0, shake = 0, note = '', noteUntil = 0;
  const say = (t: string, now: number) => { note = t; noteUntil = now + 2500; };

  const enter = (v: Vehicle) => {
    riding = v;
    const rig = fleet.enter(v);
    player.figure.group.visible = false;
    if (v.spec.leans) rig.seat(rider.group);
  };
  const leave = () => {
    if (!riding) return;
    const v = riding, c = Math.cos(v.heading), s = Math.sin(v.heading);
    // Driver's side first, then the other side, the back and the front.
    const w = v.spec.width / 2 + RADIUS + 0.25, l = v.spec.length / 2 + RADIUS + 0.25;
    const spots = [[0.5, -w], [0.5, w], [-l, 0], [l, 0]].map(([a, b]) => [v.x + c * a - s * b, v.z + s * a + c * b]);
    const free = spots.find(([x, z]) => !city.collision.push(x, z, RADIUS) && !fleet.push(x, z, RADIUS, null, 80)
      && city.collision.sight(v.x, 1, v.z, x, 1, z) === 1) ?? spots[0];
    fleet.leave(v);
    riding = null;
    [player.x, player.z] = free;
    player.y = city.height(player.x, player.z);
    player.heading = v.heading;
    player.speed = 0;
    player.figure.group.visible = true;
  };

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
  const togglePlan = (open: boolean) => {
    planOpen = open;
    $('plan').hidden = !open;
    if (open) {
      document.exitPointerLock?.();
      const at = riding ?? player;
      map.drawFull(at.x, at.z, at.heading);
    }
  };
  $('full').addEventListener('click', (e) => {
    const p = map.pick(e);
    if (travel(p.x, p.z)) togglePlan(false);
  });
  $('play').addEventListener('click', () => {
    playing = true;
    $('start').hidden = true;
    $('hud').hidden = false;
    ($('play') as HTMLButtonElement).blur();
  });

  const ground = {
    push: (x: number, z: number, r: number): [number, number] | null => {
      const a = city.collision.push(x, z, r);
      const b = fleet.push(x + (a?.[0] ?? 0), z + (a?.[1] ?? 0), r, null, 80);
      return a || b ? [(a?.[0] ?? 0) + (b?.[0] ?? 0), (a?.[1] ?? 0) + (b?.[1] ?? 0)] : null;
    },
    height: (x: number, z: number) => city.height(x, z),
    allowed: (x: number, z: number) => city.ready(x, z) && city.inside(x, z),
  };

  let acc = 0, hudAt = 0, vehicleY = 0;
  const frame = (dt: number, now: number) => {
    const at = riding ?? player;
    city.update(at.x, at.z);
    fleet.update(at.x, at.z);

    if (playing && input.hit('KeyM')) togglePlan(!planOpen);
    if (playing && !planOpen) {
      if (input.hit('KeyT')) sky.hour += 2;
      if (input.hit('KeyG')) {
        picture.auto = false;
        picture.set(QUALITIES[(QUALITIES.indexOf(picture.quality) + 1) % QUALITIES.length]);
        say(`Qualité d'image : ${picture.quality}`, now);
      }
      if (input.hit('KeyF')) {
        if (!riding) {
          const v = fleet.nearest(player.x, player.z, 2.4);
          if (v) enter(v);
        } else if (Math.abs(riding.speed) < 4) leave();
        else say('Ralentissez pour descendre', now);
      }
      const look = input.look();
      chase.look(look.dx, look.dy, look.wheel);
      const fwd = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
      const side = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
      const jump = input.hit('Space');
      const c = Math.cos(chase.yaw), s = Math.sin(chase.yaw), n = Math.hypot(fwd, side) || 1;
      acc = Math.min(acc + dt, 0.1);
      for (let k = 0; acc >= STEP; acc -= STEP, k++) {
        if (riding) shake = Math.max(shake, fleet.drive(riding, { throttle: fwd, steer: side, handbrake: input.held('Space') }, STEP) * 0.02);
        else player.step({ x: (c * fwd - s * side) / n, z: (s * fwd + c * side) / n }, input.held('ShiftLeft', 'ShiftRight'), jump && k === 0, ground, STEP);
      }
      if (!city.inside(at.x + Math.cos(at.heading) * 6, at.z + Math.sin(at.heading) * 6)) say('Limite de la zone : la suite de la ville viendra plus tard', now);
    }
    input.endFrame();
    if (!planOpen && city.ready(at.x, at.z, 60)) {
      const me = { x: at.x, z: at.z, r: riding ? 1 : RADIUS };
      traffic.update(dt, sky.time, at.x, at.z, riding ? people.obstacles() : [...people.obstacles(), me]);
      people.update(dt, at.x, at.z, riding ? null : me, fleet.close);
    }

    if (riding?.rig) {
      const v = riding;
      vehicleY += (city.height(v.x, v.z) - vehicleY) * Math.min(1, dt * 12);
      v.place(vehicleY);
      v.rig!.update(v.speed, v.steer, dt);
      if (v.spec.leans) {
        pedals += v.speed * dt * 1.6;
        rider.ride(v.kind === 'bici' ? pedals : null);
      }
      const cx = Math.cos(v.heading), cz = Math.sin(v.heading), f = v.spec.length / 2;
      beam.intensity = night.value * 260;
      beam.position.set(v.x + cx * f, vehicleY + 0.8, v.z + cz * f);
      beam.target.position.set(v.x + cx * (f + 14), vehicleY, v.z + cz * (f + 14));
      chase.update(dt, v.x, vehicleY, v.z, v.spec.camera.distance, v.spec.camera.height * 0.62, v, city.collision);
    } else {
      beam.intensity = 0;
      player.draw();
      chase.update(dt, player.x, player.y, player.z, 4.2, 1.55, null, city.collision);
    }
    if (shake > 0.002) {
      camera.position.y += Math.sin(now * 0.09) * shake;
      shake *= Math.exp(-dt * 9);
    }

    sky.update(planOpen ? 0 : dt, riding ? new THREE.Vector3(riding.x, 0, riding.z) : player.figure.group.position);
    if (playing && !planOpen) map.drawMini(at.x, at.z, at.heading, chase.yaw, riding ? 0.75 : 1.2);
    if (now > hudAt) {
      hudAt = now + 120;
      $('street').textContent = city.net.address(at.x, at.z);
      $('hood').textContent = `${city.index.name}, Buenos Aires`;
      const h = Math.floor(sky.hour), m = Math.floor((sky.hour % 1) * 60);
      $('clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      $('ride').hidden = !riding;
      if (riding) {
        $('speed').textContent = String(Math.round(Math.abs(riding.speed) * 3.6));
        $('kind').textContent = riding.spec.label;
      }
      const close = riding ? null : fleet.nearest(player.x, player.z, 2.4);
      $('hint').textContent = now < noteUntil ? note : close ? `F : ${close.spec.label.toLowerCase()}` : '';
      const play = $<HTMLButtonElement>('play');
      if (play.disabled && city.ready(at.x, at.z, 120)) {
        play.disabled = false;
        play.textContent = 'Jouer';
        play.focus();
      }
    }
    picture.render(dt);
  };

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    frame(Math.min(0.1, Math.max(0, (now - last) / 1000)), now);
    last = now;
  });

  // For automated checks and for the browser console.
  Object.assign(window, { game: { city, fleet, traffic, people, graph, picture, camera, player, sky, chase, renderer, travel, enter, leave, get riding() { return riding; } } });
}

start().catch((e) => {
  console.error(e);
  const b = $<HTMLButtonElement>('play');
  b.textContent = 'Le chargement a échoué. Rechargez la page.';
});
