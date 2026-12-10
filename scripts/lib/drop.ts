import RAPIER from "@dimforge/rapier3d-compat";
import type { Drop, Edl } from "../../src/reel/schema";
import { FOOD_BOX } from "./edl";
import { mulberry32 } from "./wav";

// Optional "hero drop": flakes fall from above the camera and land on the
// table around the food during the hero shot. The physics is Rapier (the
// engine react-three-rapier wraps), baked here when the EDL is built rather
// than simulated live in the browser: Remotion renders frames in any order,
// so a live simulation would depend on render order. Baked positions make
// every frame a pure lookup.
//
// World: z is up, 1 unit = 100 px on the table (z = 0). A top-down pinhole
// camera at CAMERA_Z gives the on-screen scale CAMERA_Z / (CAMERA_Z - z).
// The food sits on a raised block over the food box, so flakes that hit it
// bounce off; the renderer also never draws inside the food box.

const UNIT = 100;
const CAMERA_Z = 12;
const GRAVITY = -20; // units/s^2: a lively fall that lands in ~0.7 s
const SUBSTEPS = 4; // 120 Hz physics for 30 fps output
const PIECES = 16;
const COLORS = ["#f0a040", "#ffd25e", "#fff0a0", "#ffffff"];

let ready: Promise<void> | null = null;
export const initDrop = (): Promise<void> => (ready ??= RAPIER.init());

export const bakeDrop = (from: number, durationInFrames: number, seed: number, fps = 30): Drop => {
  const rand = mulberry32(seed);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const W = 1080 / UNIT;
  const H = 1920 / UNIT;
  const box = {
    x0: FOOD_BOX.x * W - W / 2,
    x1: (FOOD_BOX.x + FOOD_BOX.w) * W - W / 2,
    y0: FOOD_BOX.y * H - H / 2,
    y1: (FOOD_BOX.y + FOOD_BOX.h) * H - H / 2,
  };

  const world = new RAPIER.World({ x: 0, y: 0, z: GRAVITY });
  world.timestep = 1 / (fps * SUBSTEPS);
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 50, 0.5).setTranslation(0, 0, -0.5).setFriction(0.9));
  // The food: a low block over the food box.
  world.createCollider(
    RAPIER.ColliderDesc.cuboid((box.x1 - box.x0) / 2, (box.y1 - box.y0) / 2, 0.15)
      .setTranslation((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, 0.15)
      .setRestitution(0.4),
  );

  const pieces: Drop["pieces"] = [];
  const bodies: RAPIER.RigidBody[] = [];
  for (let i = 0; i < PIECES; i++) {
    // Half the flakes start in the band above the food, half below it.
    const above = i % 2 === 0;
    const x = between(-W / 2 + 0.4, W / 2 - 0.4);
    const y = above ? between(box.y0 - 2.2, box.y0 - 0.5) : between(box.y1 + 0.5, box.y1 + 2.2);
    const z = between(3, 7);
    const hw = between(0.06, 0.13);
    const hh = between(0.03, 0.06);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinvel(between(-0.6, 0.6), between(-0.6, 0.6), between(-2, 0))
        .setAngvel({ x: between(-6, 6), y: between(-6, 6), z: between(-8, 8) }),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hw, hh, 0.01).setRestitution(0.35).setFriction(0.8).setDensity(0.5),
      body,
    );
    bodies.push(body);
    pieces.push({ w: round(hw * 2 * UNIT, 1), h: round(hh * 2 * UNIT, 1), color: COLORS[i % COLORS.length] });
  }

  const frames: number[][] = [];
  for (let f = 0; f < durationInFrames; f++) {
    const row: number[] = [];
    for (const b of bodies) {
      const p = b.translation();
      const q = b.rotation();
      const s = CAMERA_Z / (CAMERA_Z - p.z);
      const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
      row.push(
        round(540 + p.x * UNIT * s, 1),
        round(960 + p.y * UNIT * s, 1),
        round(s, 3),
        round((yaw * 180) / Math.PI, 1),
      );
    }
    frames.push(row);
    for (let k = 0; k < SUBSTEPS; k++) world.step();
  }
  world.free();
  return { from, durationInFrames, foodBox: { ...FOOD_BOX }, pieces, frames };
};

// Adds a drop over the hero shot (initDrop() must have resolved).
export const withDrop = (edl: Edl): Edl => {
  const hero = edl.shots.find((s) => s.role === "hero");
  return hero ? { ...edl, drop: bakeDrop(hero.from, hero.durationInFrames, hero.from + 1) } : edl;
};

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
