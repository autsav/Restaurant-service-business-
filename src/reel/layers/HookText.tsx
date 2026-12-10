import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import type { TimedText } from "../schema";
import { baseText, clampLines, useFittedFontSize } from "./text";

// The on-screen hook: visible from frame 0 (sound-off viewers read it before
// anything else), top of the safe zone, 64-96 px on up to 3 lines. A small
// 6-frame settle (1.06 -> 1) adds life without hiding it on frame 0.
// Rendered inside a <Sequence> covering text.hook.

export const HookText: React.FC<{ hook: TimedText; top: number }> = ({ hook, top }) => {
  const frame = useCurrentFrame();
  const fontSize = useFittedFontSize(hook.text, { maxLines: 3, max: 96, min: 64, weight: 800 });
  if (fontSize === null) return null;
  return (
    <div
      style={{
        ...baseText,
        ...clampLines(3),
        top,
        fontSize,
        fontWeight: 800,
        lineHeight: 1.08,
        letterSpacing: "-0.01em",
        scale: interpolate(frame, [0, 6], [1.06, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        }),
      }}
    >
      {hook.text}
    </div>
  );
};
