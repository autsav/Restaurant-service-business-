import React from "react";
import { Easing, interpolate, Sequence, useCurrentFrame } from "remotion";
import type { TimedText } from "../schema";
import { baseText, clampLines, useFittedFontSize } from "./text";

// Lower-zone text, bottom-anchored on the safe zone's bottom edge:
// - Captions: the voiceover, 1-3 words at a time, each popping in on its
//   first frame (3-frame settle).
// - LowerText: a held line (dish + price during the hero shot, the CTA).

const settle = (frame: number) =>
  interpolate(frame, [0, 3], [0.92, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

export const Captions: React.FC<{ captions: TimedText[]; bottom: number }> = ({ captions, bottom }) => (
  <>
    {captions.map((c, i) => (
      <Sequence key={i} from={c.from} durationInFrames={c.durationInFrames} name={`Caption: ${c.text}`} layout="none">
        <CaptionChunk text={c.text} bottom={bottom} />
      </Sequence>
    ))}
  </>
);

const CaptionChunk: React.FC<{ text: string; bottom: number }> = ({ text, bottom }) => {
  const frame = useCurrentFrame();
  const fontSize = useFittedFontSize(text, { maxLines: 2, max: 80, min: 56, weight: 800 });
  if (fontSize === null) return null;
  return (
    <div style={{ ...baseText, ...clampLines(2), bottom, fontSize, fontWeight: 800, lineHeight: 1.1, scale: settle(frame) }}>
      {text}
    </div>
  );
};

// A held two-part line, bottom-anchored: a big fitted `text` (up to 2 lines)
// with an optional small line above (`kicker`) or below (`sub`).
// Rises 24 px and fades in over 6 frames. Rendered inside a <Sequence>.
export const LowerText: React.FC<{
  text: string;
  kicker?: string;
  sub?: string;
  bottom: number;
  max: number;
  min: number;
}> = ({ text, kicker, sub, bottom, max, min }) => {
  const frame = useCurrentFrame();
  const fontSize = useFittedFontSize(text, { maxLines: 2, max, min, weight: 800 });
  if (fontSize === null) return null;
  const small: React.CSSProperties = { fontSize: 52, fontWeight: 600, lineHeight: 1.15 };
  return (
    <div
      style={{
        ...baseText,
        bottom,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        opacity: interpolate(frame, [0, 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        translate: interpolate(frame, [0, 6], ["0px 24px", "0px 0px"], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        }),
      }}
    >
      {kicker ? <div style={small}>{kicker}</div> : null}
      <div style={{ ...clampLines(2), width: "100%", fontSize, fontWeight: 800, lineHeight: 1.08 }}>{text}</div>
      {sub ? <div style={small}>{sub}</div> : null}
    </div>
  );
};
