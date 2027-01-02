import { baseColour } from './models';
import type { VehicleKind } from './specs';

/** What a workshop can spray: the name completes "repeint en …". */
export const COATS: readonly { name: string; hex: number }[] = [
  { name: 'blanc', hex: 0xe4e5e2 }, { name: 'gris', hex: 0x7f8487 }, { name: 'noir', hex: 0x0c0e10 }, { name: 'rouge', hex: 0x8f1012 },
  { name: 'orange', hex: 0xb8480f }, { name: 'jaune', hex: 0xc99a12 }, { name: 'vert', hex: 0x1d5a36 }, { name: 'bleu', hex: 0x14508a },
];

/** Taxis, buses and patrol cars wear the colours of their trade. */
export const paintable = (kind: VehicleKind): boolean => kind !== 'taxi' && kind !== 'colectivo' && kind !== 'patrullero';

/** Would nobody tell this coat from what the vehicle wears now? */
export function alike(v: { kind: VehicleKind; paint: number; coat: number | null }, coat: number): boolean {
  const a = v.coat === null ? baseColour(v.kind, v.paint) : COATS[v.coat].hex, b = COATS[coat].hex;
  return Math.hypot((a >> 16) - (b >> 16), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255)) < 30;
}
