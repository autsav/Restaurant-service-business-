import { fitTextOnNLines } from "@remotion/layout-utils";
import React, { useEffect, useState } from "react";
import { useDelayRender } from "remotion";
import { fontFamily, fontsLoaded } from "../../fonts";

// Shared text styling for the reel. Text never covers the food with a box:
// it is plain white type with a soft shadow, kept inside the safe zone.

export const SAFE_LEFT = 110;
export const SAFE_RIGHT = 192;
export const TEXT_WIDTH = 1080 - SAFE_LEFT - SAFE_RIGHT; // 778
export const MIN_FONT = 44; // nothing smaller, anywhere

export const baseText: React.CSSProperties = {
  position: "absolute",
  left: SAFE_LEFT,
  right: SAFE_RIGHT,
  fontFamily,
  color: "white",
  textAlign: "center",
  overflowWrap: "anywhere",
  textShadow: "0 3px 0 rgba(0,0,0,0.35), 0 4px 18px rgba(0,0,0,0.6), 0 0 40px rgba(0,0,0,0.35)",
};

// Waits for Inter (delayRender), then returns the largest font size between
// `min` and `max` that fits `text` on `maxLines` lines of the safe width.
export const useFittedFontSize = (
  text: string,
  opts: { maxLines: number; max: number; min: number; weight: 600 | 800 },
): number | null => {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const [handle] = useState(() => delayRender("Loading Inter to fit text"));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    fontsLoaded
      .then(() => {
        setReady(true);
        continueRender(handle);
      })
      .catch((err) => cancelRender(err));
  }, [handle, continueRender, cancelRender]);
  if (!ready) {
    return null;
  }
  const { fontSize } = fitTextOnNLines({
    text,
    maxLines: opts.maxLines,
    maxBoxWidth: TEXT_WIDTH,
    fontFamily,
    fontWeight: opts.weight,
    maxFontSize: opts.max,
    validateFontIsLoaded: true,
  });
  return Math.max(opts.min, MIN_FONT, Math.floor(fontSize));
};

export const clampLines = (lines: number): React.CSSProperties => ({
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: lines,
  overflow: "hidden",
});
