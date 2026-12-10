import { Video } from "@remotion/media";
import React from "react";
import { AbsoluteFill, CanvasImage, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { recipeTransform } from "../recipes";
import type { Shot } from "../schema";

// One shot. The picture is only ever scaled and moved (the recipe), never
// filtered. Clips are cover-fit (they are filmed vertical). Photos keep their
// whole frame: contain-fit over a blurred copy of themselves (the blur is
// on the background layer only, as in the Teaser).
//
// Rendered inside a <Sequence>, so useCurrentFrame() is shot-local.
// `volumeAt` gives the clip's sound level per shot-local frame.

export const ShotLayer: React.FC<{ shot: Shot; volumeAt: (frame: number) => number }> = ({ shot, volumeAt }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const t = recipeTransform(shot.recipe, frame, shot.durationInFrames, shot.accents);
  const move: React.CSSProperties = {
    transform: `translate(${t.x}%, ${t.y}%) scale(${t.scale})`,
  };
  const { source } = shot;

  if (source.kind === "clip") {
    return (
      <AbsoluteFill style={move}>
        <Video
          src={staticFile(source.src)}
          trimBefore={source.trimBefore}
          playbackRate={source.playbackRate}
          volume={source.volume === 0 ? 0 : (f) => volumeAt(f)}
          muted={source.volume === 0}
          objectFit="cover"
          style={{ width, height }}
        />
      </AbsoluteFill>
    );
  }

  const src = staticFile(source.src);
  const photoAspect = source.width / source.height;
  const coverOk = Math.abs(photoAspect - width / height) < 0.08;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {coverOk ? null : (
        <AbsoluteFill>
          <CanvasImage
            src={src}
            fit="cover"
            width={width}
            height={height}
            style={{ width, height, scale: 1.1, filter: "blur(40px) brightness(0.5)" }}
          />
        </AbsoluteFill>
      )}
      <AbsoluteFill style={move}>
        <CanvasImage src={src} fit={coverOk ? "cover" : "contain"} width={width} height={height} style={{ width, height }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
