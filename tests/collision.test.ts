import { expect, it } from 'vitest';
import { CollisionWorld } from '../src/world/collision';

const world = () => {
  const w = new CollisionWorld();
  w.addRing('a', [10, 0, 20, 0, 20, 10, 10, 10], 6);
  return w;
};

it('pushes a circle out of a wall and leaves distant ones alone', () => {
  const [dx, dz] = world().push(9.8, 5, 0.5)!;
  expect(dx).toBeCloseTo(-0.3);
  expect(dz).toBeCloseTo(0);
  expect(world().push(5, 5, 0.5)).toBeNull();
});

it('handles posts', () => {
  const w = new CollisionWorld();
  w.addPost('a', 0, 0, 0.2);
  expect(w.push(0.5, 0, 0.4)![0]).toBeCloseTo(0.1);
});

it('blocks the camera behind walls but lets it see over low ones', () => {
  expect(world().sight(5, 2, 5, 15, 2, 5)).toBeCloseTo(0.5);
  expect(world().sight(5, 9, 5, 15, 9, 5)).toBe(1);
});

it('forgets a tile once it is unloaded', () => {
  const w = world();
  w.remove('a');
  expect(w.push(9.8, 5, 0.5)).toBeNull();
});
