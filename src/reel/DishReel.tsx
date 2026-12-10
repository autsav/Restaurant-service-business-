import React from "react";
import { AbsoluteFill, type CalculateMetadataFunction, Freeze, Sequence } from "remotion";
import { AudioMix } from "./layers/AudioMix";
import { Captions, LowerText } from "./layers/Captions";
import { HeroDropLayer } from "./layers/HeroDrop";
import { HookText } from "./layers/HookText";
import { PixelFxLayer } from "./layers/PixelFx";
import { PriceCardLayer } from "./layers/PriceCard";
import { ShotLayer } from "./layers/Shot";
import { baseText, clampLines, useFittedFontSize } from "./layers/text";
import type { CoverProps, Edl } from "./schema";

// Renders one EDL (see schema.ts). Every decision was made by the pipeline;
// this component only draws it. Shots are back-to-back Sequences with hard
// cuts (no transition frames). Text sits in the safe zone on top.

export const DishReel: React.FC<Edl> = (edl) => {
  const { text, safeZone, height } = edl;
  const lowerBottom = safeZone.bottom;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <ReelShots edl={edl} />

      {edl.drop ? <HeroDropLayer drop={edl.drop} /> : null}
      {edl.overlay ? <PixelFxLayer overlay={edl.overlay} /> : null}
      {edl.priceCard ? <PriceCardLayer card={edl.priceCard} /> : null}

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

// The picture track: back-to-back shots, hard cuts.
const ReelShots: React.FC<{ edl: Edl }> = ({ edl }) => (
  <>
    {edl.shots.map((shot, i) => (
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
  </>
);

// Cover image: one real frame of the reel (no other text), with a title in
// the central 3:4 area (y 240-1680), which is what profile grids show.
// The shot under `at` is drawn directly, frozen at its local frame (a Freeze
// around the Sequences does not move them, so this is the reliable form).
export const DishCover: React.FC<CoverProps> = ({ edl, at, title }) => {
  const fontSize = useFittedFontSize(title, { maxLines: 3, max: 112, min: 72, weight: 800 });
  const shot = edl.shots.find((s) => at >= s.from && at < s.from + s.durationInFrames) ?? edl.shots[0];
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <Freeze frame={Math.max(0, at - shot.from)}>
        <ShotLayer shot={shot} volumeAt={() => 0} />
      </Freeze>
      {fontSize === null ? null : (
        <div
          style={{
            ...baseText,
            ...clampLines(3),
            left: 110,
            right: 110,
            bottom: 240 + 120,
            fontSize,
            fontWeight: 800,
            lineHeight: 1.05,
            letterSpacing: "-0.01em",
          }}
        >
          {title}
        </div>
      )}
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
