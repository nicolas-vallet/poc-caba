export type VehicleKind = 'auto' | 'taxi' | 'bici' | 'moto' | 'camion' | 'colectivo' | 'ambulancia' | 'autobomba' | 'patrullero';
/** Those with beacons and a siren. */
export const URGENT: ReadonlySet<VehicleKind> = new Set<VehicleKind>(['ambulancia', 'autobomba', 'patrullero']);

export interface VehicleSpec {
  label: string;
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  /** m/s */
  topSpeed: number;
  reverseSpeed: number;
  /** m/s² from standstill, fading to zero at top speed. */
  accel: number;
  brake: number;
  /** Largest sideways acceleration in a bend, m/s². */
  grip: number;
  /** Full steering lock, rad. */
  lock: number;
  /** Share of the weight on the front axle, height of the centre of gravity, driven axle. */
  front: number;
  cog: number;
  drive: 'front' | 'rear';
  /** Two-wheelers lean into bends. */
  leans: boolean;
  mass: number;
  camera: { distance: number; height: number };
}

const kmh = (v: number) => v / 3.6;

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  auto: {
    label: 'Voiture', length: 4.2, width: 1.75, height: 1.48, wheelbase: 2.55, topSpeed: kmh(165), reverseSpeed: kmh(35),
    accel: 8.2, brake: 13, grip: 11.5, lock: 0.6, front: 0.6, cog: 0.55, drive: 'front', leans: false, mass: 1200, camera: { distance: 7.5, height: 2.4 },
  },
  taxi: {
    label: 'Taxi porteño', length: 4.45, width: 1.75, height: 1.5, wheelbase: 2.6, topSpeed: kmh(155), reverseSpeed: kmh(35),
    accel: 7.6, brake: 12.8, grip: 11.3, lock: 0.6, front: 0.59, cog: 0.55, drive: 'front', leans: false, mass: 1250, camera: { distance: 7.5, height: 2.4 },
  },
  bici: {
    label: 'Vélo', length: 1.75, width: 0.55, height: 1.05, wheelbase: 1.05, topSpeed: kmh(32), reverseSpeed: kmh(4),
    accel: 3.4, brake: 7.5, grip: 7.2, lock: 0.75, front: 0.5, cog: 0.5, drive: 'rear', leans: true, mass: 90, camera: { distance: 4.6, height: 2 },
  },
  moto: {
    label: 'Moto', length: 2.05, width: 0.75, height: 1.1, wheelbase: 1.35, topSpeed: kmh(150), reverseSpeed: kmh(5),
    accel: 11, brake: 13, grip: 12, lock: 0.6, front: 0.5, cog: 0.45, drive: 'rear', leans: true, mass: 220, camera: { distance: 5.4, height: 2.1 },
  },
  ambulancia: {
    label: 'Ambulance', length: 5.9, width: 2, height: 2.72, wheelbase: 3.65, topSpeed: kmh(140), reverseSpeed: kmh(25),
    accel: 6, brake: 11.5, grip: 9.4, lock: 0.64, front: 0.5, cog: 0.85, drive: 'rear', leans: false, mass: 3400, camera: { distance: 10, height: 3.6 },
  },
  autobomba: {
    label: 'Autobomba', length: 7.9, width: 2.5, height: 3.15, wheelbase: 4.3, topSpeed: kmh(105), reverseSpeed: kmh(18),
    accel: 4.1, brake: 9.5, grip: 7.1, lock: 0.64, front: 0.42, cog: 1.15, drive: 'rear', leans: false, mass: 14500, camera: { distance: 13, height: 4.6 },
  },
  patrullero: {
    label: 'Patrullero', length: 4.45, width: 1.75, height: 1.5, wheelbase: 2.6, topSpeed: kmh(175), reverseSpeed: kmh(38),
    accel: 8.8, brake: 13.4, grip: 12, lock: 0.6, front: 0.59, cog: 0.54, drive: 'front', leans: false, mass: 1380, camera: { distance: 7.5, height: 2.4 },
  },
  camion: {
    label: 'Camion', length: 8.2, width: 2.4, height: 3.3, wheelbase: 4.8, topSpeed: kmh(100), reverseSpeed: kmh(18),
    accel: 3.4, brake: 9, grip: 6.7, lock: 0.62, front: 0.45, cog: 1.1, drive: 'rear', leans: false, mass: 9000, camera: { distance: 13, height: 4.6 },
  },
  colectivo: {
    label: 'Colectivo', length: 10.8, width: 2.5, height: 3.15, wheelbase: 5.6, topSpeed: kmh(85), reverseSpeed: kmh(15),
    accel: 3, brake: 8.6, grip: 6.2, lock: 0.72, front: 0.42, cog: 1, drive: 'rear', leans: false, mass: 12000, camera: { distance: 15, height: 5 },
  },
};
