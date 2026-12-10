import { Audio } from "@remotion/media";
import React from "react";
import { interpolate, Sequence, staticFile, useVideoConfig } from "remotion";
import type { Edl } from "../schema";

// The music bed, voiceover and SFX. (Each clip's own sound, the ASMR layer,
// plays from its <Video> in ShotLayer.) The bed and clip sound duck under
// the voiceover via `duck`. Final loudness (-14 LUFS) is set after render.

export const AudioMix: React.FC<{ audio: Edl["audio"]; duck: (frame: number) => number }> = ({ audio, duck }) => {
  const { durationInFrames } = useVideoConfig();
  const { bed, voiceover, sfx } = audio;
  return (
    <>
      {bed ? (
        <Audio
          src={staticFile(bed.src)}
          trimBefore={bed.startFrom}
          // 3-frame tail fade: the loop restarts on a downbeat without a click.
          volume={(f) =>
            bed.volume *
            duck(f) *
            interpolate(f, [durationInFrames - 3, durationInFrames - 1], [1, 0], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })
          }
        />
      ) : null}
      {voiceover ? (
        <Sequence from={voiceover.from} durationInFrames={voiceover.durationInFrames} name="Voiceover" layout="none">
          <Audio src={staticFile(voiceover.src)} volume={voiceover.volume} />
        </Sequence>
      ) : null}
      {sfx.map((s, i) => (
        <Sequence key={i} from={s.from} durationInFrames={15} name={`SFX ${s.src}`} layout="none">
          <Audio src={staticFile(s.src)} volume={s.volume} />
        </Sequence>
      ))}
    </>
  );
};
