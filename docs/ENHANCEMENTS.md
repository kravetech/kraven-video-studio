# Timed B-roll, zooms and sound effects

Part of **Kraven Video Studio** — You shoot. AI edits. You approve.

Choose placement manually, using the spoken content as the guide. These optional cues composite directly in `CaptionedClip`; exporting standalone B-roll for external placement remains supported. Avoid adding effects merely because the feature exists.

All times are milliseconds on the edited master, after cuts. Pass the edit JSON using `--edit` in `render:final` or the existing `calloutsSrc` property in a preview. See `examples/enhancements.example.json` for a complete cue-only example; its timeline requires at least seven seconds of video.

```json
{
  "brollLook": "dark",
  "broll": [
    {"atMs": 2241, "variant": "keyword", "primary": "One clear idea", "icons": ["idea"], "sound": "auto"}
  ],
  "zooms": [
    {"atMs": 200, "durationMs": 1600, "scale": 1.15}
  ],
  "sfx": [
    {"atMs": 700, "sound": "tap"},
    {"atMs": 6000, "sound": "land"}
  ]
}
```

- **B-roll:** twelve card variants; optional `secondary`, `beforeLabel`, `afterLabel`, `holdMs` and `spoken` fields. The card uses the video's orientation. Its duration includes the preset's entrance, hold and exit. Captions and technical callouts are suppressed on those exact frames; SRT keeps all approved words. The source video's audio continues.
- **Look:** every card is glass, in one of two finishes. `"brollLook": "light"` or `"dark"` beside `broll` sets the whole edit, and `"look"` on a card overrides it; the default is `light`. Keep to one look in a video unless a change means something. Standalone cue files take `look` for the file or a cue. Values live in `src/broll/looks.ts`.
- **Cards:** one idea at a time, in large words with depth.
  - `keyword`: an icon on glass, then the words. Without an icon, the words stand alone.
  - `phrase`: the words arrive in turn and the last one lands on glass, so end on the word that matters.
  - `number`: a figure counts up on a pane. `stat`: a percentage fills a ring.
  - `beforeAfter`: the old way steps back and the new one arrives in front of it.
  - `problemSolution`: the problem shrinks and passes behind the solution. `mythReality`: the same, with the myth struck out first.
  - `steps`: the steps wait behind each other and come forward in turn, 1.1 s apart.
  - `aiWorkflow`: one pane stays put while its icon and word change, 1.1 s apart.
  - `quote`, `warning` and `humanReview`: one line with its own mark.
- Keep each part to one or two words and let the voice carry the sentence. Long text is fitted, but it gets smaller. Three-part cards run about 4.5 s, so give them a spoken moment of that length.
- Glass takes longer to render than a flat card, only for the seconds a card is on screen. Judge a still at full size: below full size the render browser can draw the blur behind a pane incorrectly.
- **Icons:** `keyword`, `problemSolution`, `steps` and `aiWorkflow` cards take an optional `icons` array with one name per part. A `problemSolution` card may name the solution icon alone. Without icons, steps show their number, workflow tiles use bolt, spark and check, and the solution gets a check. There are 90 original icons, each with lit solid parts and frosted quiet parts:
  - General: `check`, `cross`, `arrow`, `play`, `warn`, `user`, `camera`, `spark`, `bolt`, `folder`, `file`, `memory`, `save`, `handoff`, `calendar`, `search`, `palette`, `bookmark`, `home`, `users`, `chat`, `mail`, `bell`, `clock`, `pin`, `heart`, `star`, `idea`, `target`, `chart`, `trophy`, `gift`, `cart`, `card`, `money`, `book`, `edit`, `trash`, `eye`, `link`, `image`, `mic`.
  - Software engineering: `cloud`, `database`, `server`, `api`, `code`, `terminal`, `browser`, `mobile`, `branch`, `merge`, `package`, `container`, `layers`, `network`, `queue`, `globe`, `deploy`, `settings`, `lock`, `key`, `shield`, `bug`, `test`, `monitor`, `agent`, `model`, `prompt`, `webhook`, `function`, `table`, `schema`, `commit`, `pull`, `pipeline`, `sync`, `cache`, `storage`, `balancer`, `firewall`, `gauge`, `logs`, `incident`, `plugin`, `service`, `laptop`, `badge`, `backup`, `offline`.
- **Zooms:** scales from 1 to at most 1.25, toward the existing face-biased anchor. Add `x` and `y` (fractions of the frame, 0–1) to aim at a word the speaker points to; an aimed zoom may go to 2 and never exposes the picture edge. Measure the point on a frame of the assembled master, and check the zoomed frame. Entry and exit use the preset easing. Short cues shorten their ramps so they can reach the requested scale.
- **Card sounds:** set `"sound": "auto"` on a card and its sounds meet the picture by themselves: a glide peaks on the cut, a tap on each later part and on the last word of a phrase, a land on a solution, reality, after, number or stat, a latch as `save` or `lock` shuts, and one resolve on the last workflow card in the video. For another pairing, give one name per moment, with `"none"` to skip one, such as `["glide", "latch", "none"]`; a wrong count names the moments. Changing a card's words, length or start keeps its sounds in place. Do not add a separate cue for the same moment.
- **Sounds:** the premium set is `glide`, `tap`, `land`, `latch` and `resolve`. As a separate `sfx` cue, `atMs` is the moment the sound should be loudest; playback starts early by the measured peak time of the file. `glide` and `tap` have three takes, used in turn. A glide with no room before the video starts is cut short rather than arriving late. The original `whoosh`, `hit` and `tick` still start at `atMs`, and the whoosh peaks about 0.3 s later. Every cue takes an optional linear `volume` from 0 to 4. Defaults are 3 for whoosh and 1 for every other sound, calibrated to the included assets against a voice at −16 LUFS. When the voice is left raw, the defaults are scaled to the measured voice level automatically (×0.126 at −34 LUFS); an explicit `volume` is never rescaled, so omit it to get the balanced default. Preview the actual mix and keep effects below the spoken content. Final validation checks true peak after mixing, and integrated loudness unless the voice was left raw (see [Audio standard](AUDIO-STANDARD.md#raw-voice-the-owner-mixes)).
- Use few sounds: about one per important card is plenty, and silence is a choice.
- Cues must fit within the video. B-roll cards and zoom cues cannot overlap others of the same kind. Multiple sound cues may overlap, subject to final-mix checks.

## Sound preparation

Guided setup generates effects automatically, even with `-SkipSmokeTest`. Doctor verifies the files. Manual development setup uses:

```powershell
pnpm sfx
pnpm sfx --check
```

Generation is seeded synthesis: the original three effects through FFmpeg (48 kHz mono), the premium set through plain arithmetic in `scripts/lib/premium-sfx.mjs` (48 kHz stereo). Nothing is sampled or downloaded. Files go under ignored `public/sfx/`. `pnpm sfx --check` also measures the peak of each premium file against `src/audio/premium.ts`, because that number decides when it plays; a replaced file with a different peak is refused. The source ZIP ships the generator, without WAV binaries or production-machine paths. Existing valid assets are preserved on rerun. Corrupt files fail verification; back up any custom assets before explicitly regenerating with `pnpm sfx --force`.

Every used sound's hash is captured before rendering and checked again afterwards. Changing the sound, cue file or rendering code requires a new render and validation. A previously approved caption transcript does not approve a new visual or audio mix; human review of the final package is still required.

## Checks

`pnpm check` runs TypeScript and regression tests. With FFmpeg and the render browser available, `pnpm test:media` renders both orientations with cutaways, zooms and every sound. It measures card boundaries, expected zoom crop, continuous source audio and effect frequencies, then validates and releases only the synthetic fixtures. It also checks failed release attempts after captions or sound assets change. These checks do not establish editorial approval of real recordings.

`pnpm test:sync` renders cards with their own sounds at 59.94 and 30 fps, then measures the encoded file: every sound must peak within a frame of its moment on screen.

## B-roll validation and replacement

Standalone `pnpm broll <cues.json> [outDir] [--force]` checks all cues and destinations before writing. IDs use 1–80 letters/numbers/underscores/hyphens, begin with a letter or number, are unique ignoring case, and cannot be Windows device names. Path traversal, protected destinations, aliases escaping the selected folder and source collisions are refused. Existing clips and manifests require explicit `--force` approval, including in working folders; use a fresh output folder to retain an earlier batch.

Both standalone and embedded cards use the same content/timing rules. Use 1–5 primary words per part and at most 8 secondary words. Comparisons require exactly two nonempty parts; steps allow 1–3; AI workflows require 2–3 explicit nodes. Numeric cards require an explicit finite number. Stat cards require 0–100%; use `number` for other amounts. No missing content is supplied automatically.

Every card needs 900 ms of reading time after its final reveal, including delayed steps and supporting text. The minimum is calculated from the actual variant and text; a short `holdMs` fails with the required value. No written `holdMs` is changed and no cue is moved. When `holdMs` is left out, a card uses the preset hold or its own reading minimum, whichever is longer. Existing default examples remain valid. Older short cues may need a manually reviewed longer hold and a fresh render/validation.

Audio targets and gain defaults come from the shared [audio standard](AUDIO-STANDARD.md); validate the final mix after adding effects.
