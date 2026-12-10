// Minimal types for the parts of pixelfx (plain ES modules, no types) we use.
declare module "pixelfx" {
  export type PixelFrame = { w: number; h: number; ox: number; oy: number; color: Uint32Array; light: Uint32Array };
  export type FxInstance = { update(dt: number): void; draw(frame: PixelFrame, layer?: "back" | "front"): void };
  export function createFrame(w: number, h: number, ox?: number, oy?: number): PixelFrame;
  export function createFx(mod: unknown, opts?: Record<string, unknown>): FxInstance;
  export function composite(
    frame: PixelFrame,
    out: Uint8ClampedArray,
    bg?: number | Uint32Array | null,
    lightK?: number,
  ): Uint8ClampedArray;
}
declare module "pixelfx/fx/*" {
  export const meta: { duration?: number; loop?: boolean; size?: [number, number] };
}
