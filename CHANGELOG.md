# Changelog

## 1.2.0 — Interactive Review Studio

- Run the local project dashboard with `pnpm review`. Audition hooks, select covers, switch glass styles, correct transcript words, seek cuts and effects and compare revisions. Each save regenerates a draft edit, artwork and timed captions. Existing human approvals are required for delivery.

## 1.1.0 — Local production update

- Offer independently selectable hooks and covers in video reviews. Add a vertical-short skill for dark glass B-roll and package the Codex skills alongside the Claude skills. Repair the Codex cut-word command.

## 1.0.1 — Unreleased

- Fix the reproduced Windows Node shutdown crash by pinning Node 24.22.2 (official checksum) in installer and CI, incorporating the upstream delayed-task shutdown fix. Require Node 24.20.0 or newer within Node 24 for direct production preflight; Doctor refuses a stale configured runtime.
- Add a real local HTTP redirect/fetch-rejection shutdown regression, installer/CI pin consistency coverage and Doctor stale-runtime refusal coverage.
- Persist installation-smoke phase and Node/V8/libuv versions for native-crash diagnosis; failures remain visible and no automatic retry is introduced.
- Add face-aware framing review for cross-aspect renders: `pnpm framing:review` measures the face in each selected shot with a pinned local OpenCV Haar cascade evaluated in plain JavaScript (no Python, native module or network at render time), proposes a crop anchor per shot, and writes source and vertical proof frames. Shots are classified `anchor`, `low-coverage`, `multi-face`, `face-inset` or `drift`; each needs a reasoned decision and a recorded proof-frame inspection.
- Apply reviewed framing per shot during assembly via `framingReview`/`framingDecisions`, bound to segments by exact source range. Unresolved shots render on their proposal and keep the master a preview. A single static `framing` for the whole source is unchanged and still valid.
- Pin the frontal-face cascade in the installer toolchain lock and provision it with the other private models.
- Add `pnpm render:preview` for the workflow's preview stage: it renders the captioned picture from a transcript that is not approved yet, with the reason burned into the frame by the existing composition label. It writes no render record, so validation and release still reject the output, and `pnpm render:final` continues to refuse an unapproved transcript outright. Arguments are checked before a render workspace is created.
- Redesign all twelve B-roll cards in glass, with a light and a dark look (`brollLook` for an edit, `look` for a card). One idea shows at a time, in large words with shading and shadow, on one soft easing. When `holdMs` is left out, a card takes the time its last part needs to be read; a written `holdMs` is never changed. The eight single-beat cards finish no later than before, so their existing holds stay valid; an older short hold on `keyword`, `problemSolution`, `steps` or `aiWorkflow` may need a longer value.
- The optional `accent` of a standalone card now recolors its icon and ring, and `bg` replaces the soft ground with a plain color.
- Replace the outline card icons with 90 original icons with depth, including 48 for software engineering. All earlier icon names still work.
- Add a premium sound set (`glide`, `tap`, `land`, `latch`, `resolve`), generated locally with no samples, and card sounds: `"sound": "auto"` starts each file early by its measured peak so it is loudest as the picture lands. `whoosh`, `hit` and `tick` are unchanged.
- Give the cover and the YouTube thumbnail one shared title style: lit white letters with the last line on dark glass. Titles, `|` breaks, `--closeup` and `--focus` work as before.
- Teach the project skills the glass cards: look, words, icons, card sounds, minimum times and how to bring an older edit file forward. Add the `vertical-short` skill with its cut-word check.
- Add `pnpm test:sync`, which measures sound against picture in an encoded render at 59.94 and 30 fps.
- Add icon B-roll, aimed zooms up to 2x, `pnpm cuts:sheet` spectrogram sheets for cut-word checks, and the owner-mixed raw voice policy with its optional peak trim. These were first made in a production installation.
- Rendering code changed: re-render and validate an older package before releasing it again.
- Preserve media, preferences, historical approvals and old failure evidence. This local patch does not publish a release or approve a recording.
## 1.0.0 — 2026-11-03

Initial stable baseline for this repository, prepared from the reviewed existing implementation with fresh source history.

- Portrait and landscape editing, approved captions/SRT, covers, thumbnails and timed B-roll, zoom and sound cues.
- Human transcript, synchronization, take, cut, pacing and final-delivery review gates.
- Dedicated per-job render storage, Windows process containment, safe abandoned-job recovery and configurable startup cleanup.
- Default 48-hour failed-job retention and 20 GiB cache warning; ownership, active-job and unknown-job protection.
- Pinned Windows x64 installer, diagnostics and project-local video and cache skills.
- Pinned Zod 4.6.6 and bounded retries for temporary Windows atomic-file sharing errors.
- Source-only distribution with clean local defaults, Apache-2.0 original-code licensing and retained third-party notices.

The release number starts a new repository baseline; it does not downgrade the included implementation. Existing installations are not changed by publication. See [validation](docs/VALIDATION.md) and [known issues](docs/KNOWN-ISSUES.md).
