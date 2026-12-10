import inter600 from "@fontsource/inter/files/inter-latin-600-normal.woff2";
import inter800 from "@fontsource/inter/files/inter-latin-800-normal.woff2";
import { loadFont } from "@remotion/fonts";

// Inter is bundled from local files (not Google Fonts), so a render makes
// no network calls at all. Shared by Teaser and DishReel.
export const fontFamily = "Inter";
export const fontsLoaded = Promise.all([
  loadFont({ family: fontFamily, url: inter600, weight: "600" }),
  loadFont({ family: fontFamily, url: inter800, weight: "800" }),
]);
