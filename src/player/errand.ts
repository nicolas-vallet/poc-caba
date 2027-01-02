/** Somebody on foot with a job to do: a firefighter, a paramedic. */
export interface OnFoot { x: number; z: number; heading: number; speed: number; phase: number; /** Seconds without getting anywhere. */ stuck: number; /** Seconds left of a way round something, signed by its side. */ dodge: number }

/** What moves a body out of a wall or of a vehicle, or null. */
export type Push = (x: number, z: number, r: number) => [number, number] | null;

/** One step towards a goal. True once there, or when there is nowhere to go. */
export function go(m: OnFoot, goal: [number, number] | null, dt: number, pace: number, pushes: Push[], random: () => number): boolean {
  // Whatever rolls up to them pushes them aside, standing or not.
  const aside = () => { for (const push of pushes) { const p = push(m.x, m.z, 0.3); if (p) { m.x += p[0]; m.z += p[1]; } } };
  aside();
  if (!goal) { m.speed = 0; return true; }
  const dx = goal[0] - m.x, dz = goal[1] - m.z, d = Math.hypot(dx, dz);
  if (d < 0.35) { m.speed = 0; return true; }
  m.dodge = Math.abs(m.dodge) < dt ? 0 : m.dodge - Math.sign(m.dodge) * dt;
  const a = Math.atan2(dz, dx) + (m.dodge ? Math.sign(m.dodge) * 1.35 : 0) - m.heading;
  m.heading += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 9);
  m.speed += (Math.min(pace, d * 3 + 0.4) - m.speed) * Math.min(1, dt * 6);
  const ox = m.x, oz = m.z;
  m.x += Math.cos(m.heading) * m.speed * dt;
  m.z += Math.sin(m.heading) * m.speed * dt;
  aside();
  // Held by a car or a tree: goes round it, on one side then on the other.
  m.stuck = Math.hypot(m.x - ox, m.z - oz) < m.speed * dt * 0.4 ? m.stuck + dt : Math.max(0, m.stuck - dt);
  if (m.stuck > 0.35) { m.stuck = 0; m.dodge = (random() < 0.5 ? -1 : 1) * (0.7 + random() * 0.9); }
  m.phase += m.speed * dt * 2.6;
  return false;
}
