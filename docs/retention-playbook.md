# Retention playbook: what the dish reel does, second by second

This explains the editing rules built into `scripts/lib/edl.ts` and why each one is there. Nothing here guarantees views. Each rule is a bet that keeps a viewer watching a little longer, and `docs/measurement.md` is how you check the bet against your own numbers.

The pacing notes draw on general short-form practice and on reading Lemo-Opuscar's approach to pacing (see `docs/repos.md`). They are written in our own words; none of its text is copied.

## The shape of a reel

```
0 s        ~1 s       ~2 s                ~60 %                     end-2 s   end
| hook A   | hook B   | body shots (2–3 s each, on the beat) | hero | ... | CTA |  → loops to 0 s
```

| Moment | What the system does | Why |
|---|---|---|
| Frame 0 | Opens on the clip's strongest action: motion × sound (a sizzle, a pour, a crunch). No logo, no intro card. | The first second decides the swipe. Movement and sound stop the thumb. |
| Frame 0 | The hook line is on screen from the first frame, inside the safe zone, at 64–96 px. | Most people start with sound off, so the words have to do the hooking. |
| ≤ 0.3 s | The voiceover starts (when there is one). | A human voice early on raises the 3-second hold. |
| ≤ 1.5 s | First cut, on a beat. | An early change in picture shows the viewer that the video moves. |
| Every 2–3 s | A cut on the beat (exact to the frame), with gentle push-ins or drifts between. | Fast enough to feel alive, slow enough to see the food. Cuts that land on the music feel intentional. |
| Throughout | The clips' own sound (crackle, sizzle) is kept, ducked under the voice. Captions run 1–3 words at a time. | Food ASMR is the format's native pleasure. Captions serve viewers watching with sound off. |
| ~60 % | The hero shot: the best remaining moment, on a downbeat, with one punch-in at its action peak. The dish name and price appear. | A payoff past the middle gives a reason to keep watching. |
| Last ~2 s | One CTA ("Find it at" + the restaurant). | One ask, stated plainly. More asks dilute it. |
| End → start | The CTA shows the frames just before hook A, so the last frame flows into the first. | A seamless loop gets rewatches, and many platforms count rewatches. |

## Pacing notes

- **Establish, escalate, pay off.** The hook shows what it is. The body builds with different angles, closer shots and more sound. The hero is the best moment. Don't put the best shot first and then have nowhere to go, unless the hook *is* the best shot and the hero is a close-up of it.
- **Cut on motion or on sound, not mid-stillness.** A cut that lands as a knife hits the board feels deliberate. The beat grid gives the timing; the clip scores pick the moment inside each shot.
- **Hold long enough to read.** Under about 1.5 s, a food shot becomes a blur of colour. The builder never cuts body shots shorter than that.
- **Change one thing per cut:** the angle, the distance or the action. Two near-identical shots in a row feel like a mistake.
- **Fewer impacts are stronger.** At most 3 full-frame punches per reel, at least 16 beats apart. Constant punching numbs the eye.
- **The loop is part of the edit.** End on something that leads back into the opening. Never fade to black.

## Platform lengths (`data/platforms.ts`)

| Platform | Range | Target |
|---|---|---|
| TikTok | 12–18 s | 15 s |
| Instagram Reels | 20–30 s | 24 s |
| YouTube Shorts | 20–35 s | 26 s |
| Facebook Reels | 20–30 s | 24 s |

Shorter is easier to finish, and finishing (plus rewatching) is what spreads a video. The lengths are starting points; change them when your own numbers say so.

## Safe zones

Text stays within x 110–888 and y 290–1248 (1080×1920), clear of each app's buttons, captions and progress bar. Nothing smaller than 44 px. The cover title stays in the central 3:4 area (y 240–1680), because grids crop covers.

## Honesty rules (UK CAP code and platform rules)

- Hook lines and captions are filled only from `dish.json` facts: name, price, location and the owner's own line.
- `dish.json` rejects fake urgency ("limited time", "hurry", "selling out"), unproven superlatives ("best in London", "#1", "award-winning") and "new" unless `isNew` is true.
- **The food is never altered.** No filters, grading, sharpening, AI enhancement or generative fill. Only scale, position, crop, trim and speed. The optional overlays (sparkle, hero-drop flakes) are abstract graphics clipped out of the food area, never fake ingredients.
- Mark an AI voice as AI where the platform asks (the posting checklist reminds you).
- Use only licensed music. A song you can't use commercially gets the post muted or taken down.

## A/B testing

`--variants 2 --vary hook` makes versions that differ only in the hook line. `--vary shot` changes only the opening shot. Change one thing at a time, or you won't know what worked. Instagram's Trial Reels is the cleanest place to test hooks. See `docs/measurement.md`.
