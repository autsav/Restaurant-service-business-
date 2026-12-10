"""Optional, offline: an animated price card with a transparent background.

    uv run --project extras/manim python extras/manim/price_card.py \
        --price "£9.50" --detail "serves 2" --out in/<restaurant>/<dish>/price-card.webm

Then add it to a reel:  npm run reel -- --dish in/<restaurant>/<dish> --price-card <that file>

The card is graphics only (no food pixels): a dark pill that opens from the
centre, the price counting up to its real value, and an optional detail line.
1.8 s at 30 fps, 900x360, VP9 WebM with alpha. Needs cairo and pango
(Debian/Ubuntu: apt-get install libcairo2-dev libpango1.0-dev). It is never
run by the normal pipeline.
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")

from manim import (  # noqa: E402
    DOWN,
    UP,
    FadeIn,
    RoundedRectangle,
    Scene,
    Text,
    ValueTracker,
    always_redraw,
    config,
    linear,
    rate_functions,
)

WIDTH, HEIGHT, FPS = 900, 360, 30
FONT = "Inter"  # Pango falls back to a sans font if Inter isn't installed
GOLD = "#FFD25E"
INK = "#111111"


def parse_price(price: str) -> tuple[str, float, int]:
    """'£9.50' -> ('£', 9.5, 2). Only a currency symbol and a plain number."""
    m = re.fullmatch(r"\s*([£$€]?)\s*(\d{1,4})(?:\.(\d{1,2}))?\s*", price)
    if not m:
        raise ValueError(f"price must look like £9.50, $12 or 8.5; got {price!r}")
    whole, frac = m.group(2), m.group(3) or ""
    return m.group(1), float(f"{whole}.{frac or 0}"), len(frac)


class PriceCard(Scene):
    price = "£9.50"
    detail = ""

    def construct(self) -> None:
        symbol, value, places = parse_price(self.price)
        pill = RoundedRectangle(corner_radius=0.55, width=7.4, height=2.6 if self.detail else 2.0)
        pill.set_fill(INK, opacity=0.82).set_stroke(GOLD, width=4)
        centre = pill.get_center() + (UP * 0.32 if self.detail else 0)

        def label(v: float) -> Text:
            t = Text(f"{symbol}{v:.{places}f}", font=FONT, weight="BOLD", color=GOLD, font_size=110)
            return t.move_to(centre)

        tracker = ValueTracker(0)
        price = always_redraw(lambda: label(tracker.get_value()))

        self.play(FadeIn(pill, scale=0.4), run_time=0.3, rate_func=rate_functions.ease_out_cubic)
        self.add(price)
        self.play(tracker.animate.set_value(value), run_time=0.7, rate_func=rate_functions.ease_out_cubic)
        price.clear_updaters()
        self.remove(price)
        final = label(value)  # exactly the real price, whatever the easing did
        self.add(final)
        if self.detail:
            line = Text(self.detail, font=FONT, weight="MEDIUM", color="#FFFFFF", font_size=44)
            line.next_to(final, DOWN, buff=0.22).set_x(pill.get_x())
            self.play(FadeIn(line, shift=UP * 0.15), run_time=0.3, rate_func=linear)
        self.wait(1.8 - self.renderer.time)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--price", required=True)
    p.add_argument("--detail", default="")
    p.add_argument("--out", required=True)
    a = p.parse_args()
    try:
        parse_price(a.price)
        if len(a.detail) > 24:
            raise ValueError("--detail must be 24 characters or fewer")
        out = Path(a.out).resolve()
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            config.update(
                {
                    "pixel_width": WIDTH,
                    "pixel_height": HEIGHT,
                    "frame_width": 8.0,  # scene units: the 7.4-wide pill plus a margin
                    "frame_height": 8.0 * HEIGHT / WIDTH,
                    "frame_rate": FPS,
                    "transparent": True,
                    "format": "webm",
                    "media_dir": tmp,
                    "output_file": "card",
                    "disable_caching": True,
                    "verbosity": "ERROR",
                    "progress_bar": "none",
                }
            )
            PriceCard.price, PriceCard.detail = a.price, a.detail
            scene = PriceCard()
            scene.render()
            shutil.copyfile(scene.renderer.file_writer.movie_file_path, out)
        print(out)
        return 0
    except Exception as err:  # one-line error for scripts
        print(f'{{"ok":false,"code":"PRICE_CARD_FAILED","message":{str(err).splitlines()[0]!r}}}', file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
