import React from "react";
import { AbsoluteFill, type CalculateMetadataFunction, Sequence } from "remotion";
import { AudioMix } from "./layers/AudioMix";
import { Captions, LowerText } from "./layers/Captions";
import { HookText } from "./layers/HookText";
import { ShotLayer } from "./layers/Shot";
import type { Edl } from "./schema";

// Renders one EDL (see schema.ts). Every decision was made by the pipeline;
// this component only draws it. Shots are back-to-back Sequences with hard
// cuts (no transition frames). Text sits in the safe zone on top.

export const DishReel: React.FC<Edl> = (edl) => {
  const { shots, text, safeZone, height } = edl;
  const lowerBottom = safeZone.bottom;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {shots.map((shot, i) => (
        <Sequence
          key={i}
          from={shot.from}
          durationInFrames={shot.durationInFrames}
          premountFor={30}
          name={`${i + 1}. ${shot.role} (${shot.recipe})`}
        >
          <ShotLayer shot={shot} volumeAt={(f) => clipVolume(edl, shot, f)} />
        </Sequence>
      ))}

      <Sequence from={text.hook.from} durationInFrames={text.hook.durationInFrames} name="Hook text" layout="none">
        <HookText hook={text.hook} top={safeZone.top} />
      </Sequence>

      <Captions captions={text.captions} bottom={lowerBottom} />

      {text.label ? (
        <Sequence from={text.label.from} durationInFrames={text.label.durationInFrames} name="Dish label" layout="none">
          <LowerText text={text.label.text} sub={text.label.sub} bottom={lowerBottom} max={76} min={56} />
        </Sequence>
      ) : null}

      <Sequence from={text.cta.from} durationInFrames={text.cta.durationInFrames} name="CTA" layout="none">
        <LowerText
          kicker={text.cta.text}
          text={text.restaurant}
          bottom={Math.round(height * 0.5) - 200}
          max={104}
          min={64}
        />
      </Sequence>

      <AudioMix audio={edl.audio} duck={(f) => duckAt(edl, f)} />
    </AbsoluteFill>
  );
};

// While the voiceover plays, clip sound and the bed drop to `duck`, with a
// 6-frame ramp either side so the change is heard as a mix, not a jump.
export const duckAt = (edl: Edl, globalFrame: number): number => {
  const vo = edl.audio.voiceover;
  if (!vo) return 1;
  const ramp = 6;
  const a = vo.from;
  const b = vo.from + vo.durationInFrames;
  const d = edl.audio.duck;
  if (globalFrame <= a - ramp || globalFrame >= b + ramp) return 1;
  if (globalFrame < a) return 1 - ((globalFrame - (a - ramp)) / ramp) * (1 - d);
  if (globalFrame > b) return d + ((globalFrame - b) / ramp) * (1 - d);
  return d;
};

const clipVolume = (edl: Edl, shot: Edl["shots"][number], localFrame: number): number =>
  shot.source.kind === "clip" ? shot.source.volume * duckAt(edl, shot.from + localFrame) : 0;

export const calculateDishReelMetadata: CalculateMetadataFunction<Edl> = ({ props }) => ({
  durationInFrames: props.durationInFrames,
  fps: props.fps,
  width: props.width,
  height: props.height,
});
