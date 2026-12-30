---
name: vertical-short
description: Edit a raw talking-head recording into a finished vertical 9:16 short (Reels, TikTok, YouTube Shorts) with a strong hook, tight cuts, captions, B-roll cards with icons, zooms and sound effects, and a strict cut-off-word review before any preview. Use when the owner gives a raw talking-head clip and wants a short, or asks to add B-roll, zoom or sound effects to one, or says a word is cut off.
---

# Vertical short

A recipe on top of the `video-studio` skill. That skill's rules still apply (raw files, approvals, take review, noise, release); read it and `docs/WORKFLOW.md` first. This file adds the shape of a good short and the cut-word gate.

Run commands from the project root in PowerShell, and load the tools in every call: `. .\Start-Video-Studio.ps1 -Shell; pnpm ...`. Do not open two studio shells at the same moment: both rewrite the same launcher file and one fails. To run work side by side, load the tools once and start the jobs from that shell.

**The rule that matters most: the owner should never be the one who finds a cut-off word.** A whole, clear word beats a tighter cut. No preview is shown until the cut-word gate below is done.

## Start

- Read `studio.local.json` (voice policy, language, folders) and the memory notes on edits the owner liked. If a liked edit has the same format, start from its edit file.
- Defaults when the owner does not say: `vertical-1080`, 1 to 2 minutes, voice as the studio setting says, all enhancements on.
- Portrait source: no framing review. Landscape source: `docs/FRAMING-REVIEW.md` first. A face-centred crop of a screen recording loses the demo.

## Shape

These numbers come from edits the owner approved. They are a starting point, not a quota.

| | Talking to camera | Pointing at a board or screen |
| --- | --- | --- |
| Kept from the raw | about half | about a third |
| Typical clip | about 6 s | 2 to 3 s |
| Something new on screen | every 8 to 9 s | every 6 to 7 s |
| Cards | about 1 per 20 s | about 1 per 15 s |
| Zooms | light, 1.08 to 1.15 | aimed at the word, 1.35 to 1.6 |

1. **Hook (first 3 to 7 s).** Lift the strongest line from anywhere in the recording: the viewer's problem or the core claim. Drop the slow opening. Prepare 2 or 3 alternatives for the review page.
2. **One idea per beat**, in the speaker's own words: problem, what it is, how it works or an example, one-line close.
3. **Remove** thinking sounds, hesitation fillers, dead air, false starts and repeated takes. Decide each one; some fillers belong to the sentence.
4. **Check double wording.** Whisper hides restarts ("so basically, so basically"). Transcribe each kept clip on its own and keep the last complete take.

## Cut-word gate

Set each clip edge by hand, with `"tighten": false, "snapIn": [0,0], "snapOut": [0,0]`, so the assembler does not move an edge you checked.

After `assemble-cut.mjs` and `verify-cut.mjs`, do all four:

1. **Timing check**
   `node .agents/skills/vertical-short/scripts/cut-words.mjs <edit.json> <master.cuts.json> <raw.json>`
   It compares every edge with the raw word timings. `<raw.json>` is the transcript of the raw recording, not of the master and not `.captions.json`. SUSPECT and UNSURE mean "look here first". Many turn out whole, and it can miss some, so step 2 still covers every edge.
2. **Spectrograms**
   `pnpm cuts:sheet <master.cuts.json>` and look at every tile. Count the syllables on the kept side. Keep the weak endings: n, m, s, f, k, t, "-ng", "-xt". A quiet gap of 50 to 100 ms is often inside the word ("na|tin", "con-te|xt").
3. **Corrections**
   A caption correction that makes a word longer next to a cut ("build" to "building") can indicate a clipped word. Check the audio before fixing the text.
4. **Finished thought**
   A whole word still sounds cut when the speaker runs straight on. End the clip where the sentence ends and the pitch falls, even if it runs longer.

**Fix**, in this order: move the edge past the full word; end on the next finished thought; use a clean take of the same phrase from elsewhere in the raw; drop the phrase. Never hide a cut word with a sound effect, a card or a corrected caption.

Then assemble again and repeat 1 and 2 until every flagged edge is either moved or confirmed whole, with a short note for each. Do not use a new Whisper pass as proof: it writes the full word from the first syllable.

## Enhancements

Add these after the cuts are final. All go in the edit file; `docs/ENHANCEMENTS.md` has the fields and limits. Times are on the edited master, so when an edge moves, recalculate every cue. Give each cue its `spoken` words.

| Enhancement | Use it for | How |
| --- | --- | --- |
| **B-roll card** `broll` | a definition, contrast, list or key line, on light or dark glass | `keyword` for a term, `steps` for a list, `beforeAfter`, `problemSolution` or `mythReality` for a contrast, `aiWorkflow` for a flow, `number` or `stat` for a figure the speaker actually says. The main definition gets its own card. One or two words per part (5 at most), in the speaker's words. |
| **Icons** `icons` | making a card quick to read | One per part, on `keyword`, `problemSolution`, `steps` and `aiWorkflow` only. Pick the icon for the meaning from the 90 in `docs/ENHANCEMENTS.md`. |
| **Zoom** `zooms` | a stressed line, or a word being pointed at | Without `x`/`y` it pushes toward the face (max 1.25). With `x`/`y` it aims at a point (max 2). Measure the point on a frame of the master. |
| **Card sound** `sound` | supporting a card | `"sound": "auto"` on the card. It meets the cut, each later part and the final landing by itself. |
| **Other sound** `sfx` | a zoom or a key moment with no card | `tap` for a small accent, `land` at most once for the key moment. `atMs` is when it is loudest. Leave `volume` out so it follows the voice level. |
| **Punch-in** `punch`, `alternate` | hiding a jump cut inside one segment | Only applies where pause tightening is on. |
| **Callout** `callouts` | naming a term while the face stays visible | Not at the same time as a card. |
| **Captions** | always | Built in: uppercase with a box on the spoken word. |

- Set `brollLook` once for the edit, follow the card times, and update an older edit file you start from. The rules are under "B-roll cards" in the `video-studio` skill.
- Never start a card on the hook's first words. Show the face first.
- Do not leave a definition or a stretch of more than about 14 s with nothing new on screen.
- No zoom under a card; it cannot be seen.
- A card must carry the idea being spoken, never a claim the speaker did not make.

## Order of work

1. `pnpm noise:assess <raw>` and `pnpm transcribe <raw> public/samples/<name> tl`
2. `pnpm takes:review` at `--min-pause-ms 400` with decisions, then the edit file
3. `pnpm preflight`, then `node scripts/assemble-cut.mjs <edit.json> public/samples/<name>-master.mp4`
4. `pnpm transcribe` the master, `node scripts/verify-cut.mjs`, then the **cut-word gate**
5. Cards, zooms and sounds
6. `pnpm render:preview` with `--edit`
7. **Check the preview yourself**: a frame from the middle of each card and zoom, card sounds under the voice, captions readable, and every edge you fixed
8. Review page, then the owner's answer
9. After approval: captions, cover (end the title on the key word; it goes on glass, see "Cover and thumbnail" in the `video-studio` skill), `pnpm render:final`, `pacing:review`, post, SRT, `pnpm validate`, `pnpm release`

Each approval is the owner's own answer. Never record one for them.

## Review page

Put the preview on screen when asking for review; do not only name the file. Include:

- the video, with buttons that jump to each cut, card and zoom
- independent hook and cover selectors. Follow [Hook and cover choices](../../../docs/WORKFLOW.md#hook-and-cover-choices) for each video edit.
- the card look used, light or dark, and that it can be switched
- the story and transcript, with every correction
- what was removed, including repeated wording
- **the cut-word result**: edges checked, which were fixed, and any edge you are not sure about, with a jump button

When the owner reports a cut word, find its edge, fix it, and run the whole gate again on every edge. One missed word usually means more. Save what was missed to memory.

## Interactive Review Studio

Prepare the [review job](../../../docs/REVIEW-STUDIO.md) and run `pnpm review` for video edits. Read the latest saved revision before assembly. Keep draft edits and timed corrections separate from transcript, listening and release approvals.
