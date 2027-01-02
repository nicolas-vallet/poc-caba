import * as THREE from 'three';

/** Half angle of the look backwards, in width. */
const HALF = (30 * Math.PI) / 180, WIDE = 576, HIGH = 240;

/** What happens behind, drawn once for all the mirrors of the vehicle: each shows its own part. */
export class RearView {
  private target = new THREE.WebGLRenderTarget(WIDE, HIGH, { type: THREE.HalfFloatType, samples: 2 });
  readonly camera = new THREE.PerspectiveCamera((Math.atan((Math.tan(HALF) * HIGH) / WIDE) * 360) / Math.PI, WIDE / HIGH, 0.3, 170);
  /** Glass of a mirror; a light tint, as real ones have. */
  readonly material = new THREE.MeshBasicMaterial({ map: this.target.texture, color: 0xdfe8ec, side: THREE.DoubleSide });
  /** Set by a mirror that is drawn: nothing is done while the driver looks elsewhere. */
  seen = true;
  private turn = 0;

  /** `hidden` is what the mirrors must not show: the vehicle itself. One picture in `every` is drawn,
   *  of what `thin` leaves: it makes the street plainer, and returns what puts it back. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, hidden: THREE.Object3D[], x: number, y: number, z: number, heading: number, every: number, thin: () => () => void): void {
    if (++this.turn % every || !this.seen) return;
    this.seen = false;
    const c = this.camera, was = hidden.map((o) => o.visible), before = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate;
    c.position.set(x, y, z);
    c.lookAt(x - Math.cos(heading), y - 0.05, z - Math.sin(heading));
    hidden.forEach((o) => (o.visible = false));
    r.shadowMap.autoUpdate = false;
    const back = thin();
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, c);
    r.setRenderTarget(before);
    back();
    r.shadowMap.autoUpdate = shadows;
    hidden.forEach((o, i) => (o.visible = was[i]));
  }

  /** A mirror of w × h in the plane z = 0, facing the driver, that shows from angle a0 (its left) to a1 (its right), positive to the right of the road. */
  glass(w: number, h: number, a0: number, a1: number, up: number, round = 0.35): THREE.BufferGeometry {
    const s = new THREE.Shape(), r = Math.min(w, h) * round, x = w / 2, y = h / 2;
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
    const g = new THREE.ShapeGeometry(s, 8), p = g.attributes.position, uv = g.attributes.uv, t = Math.tan(HALF), tv = (t * HIGH) / WIDE;
    for (let i = 0; i < p.count; i++) {
      // Looking back, the right of the road is on the left of the picture.
      const a = Math.tan(a0 + (a1 - a0) * (p.getX(i) / w + 0.5)), b = Math.tan(up * 2 * (p.getY(i) / h));
      uv.setXY(i, 0.5 - a / t / 2, 0.5 + b / tv / 2);
    }
    return g;
  }
}
