import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import type { Drop } from "../schema";

// Optional hero drop (see scripts/lib/drop.ts): flakes whose positions were
// baked by a Rapier simulation. Rendering is a lookup by frame, so it is
// deterministic. The layer is clipped to everything outside the food box,
// so no flake is ever drawn over the food.

const Flakes: React.FC<{ drop: Drop }> = ({ drop }) => {
  const frame = useCurrentFrame();
  const row = drop.frames[Math.min(frame, drop.frames.length - 1)];
  return (
    <>
      {drop.pieces.map((p, i) => {
        const [x, y, s, rot] = row.slice(i * 4, i * 4 + 4);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - p.w / 2,
              top: y - p.h / 2,
              width: p.w,
              height: p.h,
              borderRadius: p.h / 2,
              backgroundColor: p.color,
              transform: `scale(${s}) rotate(${rot}deg)`,
              boxShadow: "0 2px 6px rgba(0,0,0,0.35)",
            }}
          />
        );
      })}
    </>
  );
};

export const HeroDropLayer: React.FC<{ drop: Drop }> = ({ drop }) => {
  const { width, height } = useVideoConfig();
  const b = drop.foodBox;
  const [x0, x1, y0, y1] = [b.x * width, (b.x + b.w) * width, b.y * height, (b.y + b.h) * height];
  // Frame outline, then the food box traced the other way: evenodd cuts it out.
  const clip =
    `path(evenodd, "M0 0H${width}V${height}H0Z ` +
    `M${x0} ${y0}H${x1}V${y1}H${x0}Z")`;
  return (
    <Sequence from={drop.from} durationInFrames={drop.durationInFrames} name="Hero drop" layout="none">
      <AbsoluteFill style={{ clipPath: clip, pointerEvents: "none" }}>
        <Flakes drop={drop} />
      </AbsoluteFill>
    </Sequence>
  );
};
