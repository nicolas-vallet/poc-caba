import * as THREE from 'three';
import { Part } from '../player/body';
import { Figure, type Look } from '../player/player';
import { finish } from '../vehicles/shapes';

/** Dark shirt and trousers, cap and reflecting waistcoat. The real outfit was not checked: this one is invented. */
const UNIFORM: Look = { [Part.Top]: [0x1b2433, 0.9], [Part.Bottom]: [0x141a25, 0.9], [Part.Skin]: [0xc99272, 0.6], [Part.Hair]: [0x1c120c, 0.55], [Part.Shoe]: [0x0c0c0d, 0.4] };

export class Officer extends Figure {
  constructor() {
    const band = (y: number, r: number, h: number, hex: number) => finish(new THREE.CylinderGeometry(r, r, h, 20, 1, true).scale(0.7, 1, 1).translate(0, y, 0), hex, [0.4, 0, 0]);
    super(UNIFORM, [
      band(1.2, 0.177, 0.2, 0xc7d631), band(1.2, 0.179, 0.05, 0xd9dcdc), band(0.96, 0.172, 0.05, 0x0b0c0d),
      // Cap with its peak
      finish(new THREE.SphereGeometry(0.124, 20, 10, 0, Math.PI * 2, 0, 1.45).scale(1.06, 0.85, 0.95).translate(0.008, 1.69, 0), 0x1b2433, [0.85, 0, 0]),
      finish(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 20).scale(1, 1, 0.85).translate(0.1, 1.7, 0), 0x131925, [0.7, 0, 0]),
    ]);
  }
}
