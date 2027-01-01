const CELL = 8;

interface Edge { ax: number; az: number; bx: number; bz: number; h: number }
interface Post { x: number; z: number; r: number }
interface Cell { edges: Edge[]; posts: Post[] }

/** Solid walls and posts, seen from above. Registered and dropped tile by tile. */
export class CollisionWorld {
  private cells = new Map<number, Cell>();
  private owned = new Map<string, { cell: Cell; item: Edge | Post }[]>();

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  private add(owner: string, x0: number, z0: number, x1: number, z1: number, item: Edge | Post): void {
    let list = this.owned.get(owner);
    if (!list) this.owned.set(owner, (list = []));
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = this.key(cx, cz);
        let cell = this.cells.get(k);
        if (!cell) this.cells.set(k, (cell = { edges: [], posts: [] }));
        if ('r' in item) cell.posts.push(item);
        else cell.edges.push(item);
        list.push({ cell, item });
      }
  }

  addRing(owner: string, ring: ArrayLike<number>, h: number): void {
    const n = ring.length;
    for (let i = 0; i < n; i += 2) {
      const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n];
      this.add(owner, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { ax, az, bx, bz, h });
    }
  }

  /** Low wall or railing between two points. */
  addWall(owner: string, ax: number, az: number, bx: number, bz: number, h: number): void {
    this.add(owner, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { ax, az, bx, bz, h });
  }

  addPost(owner: string, x: number, z: number, r: number): void {
    this.add(owner, x - r, z - r, x + r, z + r, { x, z, r });
  }

  remove(owner: string): void {
    for (const { cell, item } of this.owned.get(owner) ?? []) {
      if ('r' in item) cell.posts.splice(cell.posts.indexOf(item), 1);
      else cell.edges.splice(cell.edges.indexOf(item), 1);
    }
    this.owned.delete(owner);
  }

  /** How far to move a circle so that it no longer overlaps anything, or null. */
  push(x: number, z: number, r: number): [number, number] | null {
    let px = x, pz = z, hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let cx = Math.floor((px - r) / CELL); cx <= Math.floor((px + r) / CELL); cx++)
        for (let cz = Math.floor((pz - r) / CELL); cz <= Math.floor((pz + r) / CELL); cz++) {
          const cell = this.cells.get(this.key(cx, cz));
          if (!cell) continue;
          const out = (qx: number, qz: number, min: number) => {
            const dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
            if (d >= min || d < 1e-9) return;
            px = qx + (dx / d) * min;
            pz = qz + (dz / d) * min;
            moved = hit = true;
          };
          for (const e of cell.edges) {
            const ux = e.bx - e.ax, uz = e.bz - e.az;
            const t = Math.min(1, Math.max(0, ((px - e.ax) * ux + (pz - e.az) * uz) / (ux * ux + uz * uz || 1)));
            out(e.ax + ux * t, e.az + uz * t, r);
          }
          for (const p of cell.posts) out(p.x, p.z, r + p.r);
        }
      if (!moved) break;
    }
    return hit ? [px - x, pz - z] : null;
  }

  /** Fraction 0–1 of the way from a to b that is free of walls taller than the sight line. */
  sight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    let best = 1;
    const ux = bx - ax, uz = bz - az;
    for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++)
      for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= Math.floor(Math.max(az, bz) / CELL); cz++)
        for (const e of this.cells.get(this.key(cx, cz))?.edges ?? []) {
          const vx = e.bx - e.ax, vz = e.bz - e.az, den = ux * vz - uz * vx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((e.ax - ax) * vz - (e.az - az) * vx) / den;
          const s = ((e.ax - ax) * uz - (e.az - az) * ux) / den;
          if (t >= 0 && t < best && s >= 0 && s <= 1 && ay + (by - ay) * t < e.h) best = t;
        }
    return best;
  }
}
