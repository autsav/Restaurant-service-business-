import { Freeze, OffthreadVideo, Sequence, staticFile, useVideoConfig } from "remotion";
import type { PriceCard } from "../schema";

// Optional animated price card (extras/manim/price_card.py): a transparent
// WebM, centred at the top of the safe zone. It plays once, then holds its
// last frame until the hero shot ends. `transparent` keeps the alpha channel.

export const PriceCardLayer: React.FC<{ card: PriceCard }> = ({ card }) => {
  const { width } = useVideoConfig();
  const playFrames = Math.min(card.videoFrames, card.durationInFrames);
  const video = (
    <OffthreadVideo
      src={staticFile(card.src)}
      transparent
      muted
      style={{
        position: "absolute",
        left: Math.round((width - card.width) / 2),
        top: card.top,
        width: card.width,
        height: card.height,
      }}
    />
  );
  return (
    <Sequence from={card.from} durationInFrames={card.durationInFrames} name="Price card" layout="none">
      <Sequence durationInFrames={playFrames} layout="none">
        {video}
      </Sequence>
      {card.durationInFrames > playFrames ? (
        <Sequence from={playFrames} layout="none">
          <Freeze frame={playFrames - 1}>{video}</Freeze>
        </Sequence>
      ) : null}
    </Sequence>
  );
};
