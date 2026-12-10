import { composite, createFrame, createFx } from "pixelfx";
import * as collectBurst from "pixelfx/fx/pickups/collect-burst";
import { useLayoutEffect, useRef } from "react";
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import type { Overlay } from "../schema";

// Optional pixelfx overlay (MIT, github.com/patch-gg/pixelfx), off unless the
// EDL has `overlay`. It never touches the shot layer: effects draw on their
// own canvas above it, pixels inside the food box are cleared, and opacity is
// capped by the schema.
//
// pixelfx effects are stateful (update(dt) steps a simulation), but Remotion
// renders frames in any order. So every frame rebuilds the effect from its
// seed and steps it from 0 to the current frame at 1/fps: the pixels depend
// only on the frame number.

const EFFECTS = { sparkle: collectBurst } as const;

// Warm gold ramp (dark to white) so sparkles read as "hot, fresh", not magic.
const GOLD = ["#3b1d2a", "#7a3a2c", "#c4652e", "#f0a040", "#ffd25e", "#fff0a0", "#fffbe0", "#ffffff"];

type Effect = Overlay["effects"][number];

const FxCanvas: React.FC<{ effect: Effect; foodBox: Overlay["foodBox"] }> = ({ effect, foodBox }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.ceil(width / effect.pixel);
  const h = Math.ceil(height / effect.pixel);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const fx = createFx(EFFECTS[effect.effect], {
      x: Math.round(effect.x * w),
      y: Math.round(effect.y * h),
      seed: effect.seed,
      palette: GOLD,
    });
    for (let i = 0; i < frame; i++) fx.update(1 / fps);
    const pf = createFrame(w, h);
    fx.draw(pf);
    const img = ctx.createImageData(w, h);
    composite(pf, img.data, null);
    // Keep out of the food: clear every pixel inside the food box.
    const x0 = Math.floor(foodBox.x * w);
    const x1 = Math.ceil((foodBox.x + foodBox.w) * w);
    const y0 = Math.floor(foodBox.y * h);
    const y1 = Math.ceil((foodBox.y + foodBox.h) * h);
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) img.data[(y * w + x) * 4 + 3] = 0;
    }
    ctx.putImageData(img, 0, 0);
  }, [effect, foodBox, frame, fps, w, h]);

  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      style={{ position: "absolute", inset: 0, width, height, imageRendering: "pixelated", opacity: effect.opacity }}
    />
  );
};

export const PixelFxLayer: React.FC<{ overlay: Overlay }> = ({ overlay }) => (
  <AbsoluteFill style={{ pointerEvents: "none" }}>
    {overlay.effects.map((e, i) => (
      <Sequence key={i} from={e.from} durationInFrames={e.durationInFrames} layout="none">
        <FxCanvas effect={e} foodBox={overlay.foodBox} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
