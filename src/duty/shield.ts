import type { Role } from './site';

/** Colours of their beacons, by law. */
export const COLOUR: Record<Role, string> = { bombero: '#d8352b', medico: '#2fa36b', policia: '#3566d6' };
export const LETTER: Record<Role, string> = { bombero: 'B', medico: 'A', policia: 'P' };

/** A letter on a shield, for the maps and the street. */
export function shield(c: CanvasRenderingContext2D, role: Role, x: number, y: number, s: number): void {
  c.beginPath();
  c.moveTo(x - s, y - s);
  c.lineTo(x + s, y - s);
  c.lineTo(x + s, y + s * 0.2);
  c.quadraticCurveTo(x + s * 0.8, y + s * 0.9, x, y + s * 1.25);
  c.quadraticCurveTo(x - s * 0.8, y + s * 0.9, x - s, y + s * 0.2);
  c.closePath();
  c.fillStyle = COLOUR[role];
  c.strokeStyle = '#ffffff';
  c.lineWidth = s * 0.25;
  c.lineJoin = 'round';
  c.fill();
  c.stroke();
  c.fillStyle = '#ffffff';
  c.font = `800 ${s * 1.5}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(LETTER[role], x, y + s * 0.08);
}
