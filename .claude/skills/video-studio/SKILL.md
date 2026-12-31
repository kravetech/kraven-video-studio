---
name: video-studio
description: Edit local talking-head recordings and produce branded video packages with captions, callouts, covers, post copy, validation and human review. Also render standalone B-roll in portrait or landscape.
---

# Video Studio

Follow [Hook and cover choices](../../../docs/WORKFLOW.md#hook-and-cover-choices) for each video edit. For black B-roll shorts use the sibling `vertical-short-black-broll` skill.

For a vertical talking-head short with B-roll, zooms and sound effects, also use the `vertical-short-light-broll` skill. Its cut-word gate comes before any preview.

For setup or upgrades, read root `INSTALL.md` first; copyable Claude prompts live in `docs/CLAUDE-INSTALL-PROMPT.md` and `docs/CLAUDE-UPGRADE-PROMPT.md`. For excessive render-temp usage or cleanup requests, use the `video-clear-cache` project skill; do not delete cache manually. Use the local project and its installed tools. Read `docs/WORKFLOW.md` for the edit stages and commands. Read ignored `studio.local.json` for the selected language, human reviewer, workspace and tool paths. Use `Start-Video-Studio.cmd` for Claude, or dot-source `Start-Video-Studio.ps1 -Shell` in PowerShell so child tools inherit the correct environment. Do not process media with missing or guessed tool settings.

The included preset reproduces the current Kraven minimal video style: black-and-white graphics, Geist/Geist Mono, uppercase captions with a spoken-word box, stacked cover titles with the key word on glass, restrained callouts and glass B-roll cards. Preserve that style unless the owner requests changes. Original camera footage stays in color unless explicitly requested otherwise.

Before editing, analyze framing, loudness, background noise and the complete transcript. Run the filler and dead-air pass in `docs/EDITORIAL-REVIEW.md` on every edit: the owner wants thinking sounds ("ahh"), hesitation fillers ("so", "ayan" said while thinking) and dead air removed by default — found in the audio as well as the transcript, decided per instance, cut only at measured silence, never removing a word the sentence needs. Use only the speaker's meaning; preserve natural language and delivery. Do not fabricate claims, complete unspoken sentences or omit negations. Correct transcription visibly and show the corrections for human approval.

Run preflight before assembly. The full captioned-video pipeline supports vertical-1080 and horizontal-1080. Choose the profile explicitly; review framing and the first real landscape recording before calling it visually accepted. B-roll supports both 9:16 and 16:9. Choose B-roll placement manually. Optional edit-file broll cues composite cards directly; external manual placement remains supported. Read docs/ENHANCEMENTS.md for zoom and sound cues. Use effects sparingly, review the complete picture/audio mix and revalidate after changes. Run pnpm sfx if developing outside the guided setup; never assume production-machine sound files exist.

Use deterministic verification, approval and validation scripts. Never approve transcripts, synchronization or final packages on the user's behalf. The owner's one approval of the finished video covers text, timing, cuts and package; do not ask for them separately. Human approval is required before calling any manual approval/release command. A checksum binds text/timing, not the identity of a human; the agent must still obtain explicit approval. Do not treat a CLI `--approved-by` value as proof of consent.

Raw footage is read-only. Build under the project's working directories and keep delivery files together by revision. Do not overwrite delivered files, publish externally, install global skills or connect external workspaces without explicit user instruction. No private external context is required.



When `audio.voice` in `studio.local.json` is `"raw"`, skip the noise assessment unless the owner asks for it. Otherwise read `docs/NOISE-ASSESSMENT.md` and run `pnpm noise:assess <video>` on the raw recording before planning the edit. It measures that recording's room tone against its own speech per octave band and groups the room tone into level regimes. A `voice` chain is only ever the chain that assessment proposed and verified on that source, named in the edit's `noiseAssessment`; never carry a chain over from another take or apply one by habit. A high-pass belongs below 60 Hz: when the room reaches the voice's own fundamental the honest finding is the room or the microphone, not a steeper corner. Band energy is not a listening test, and the assessment approves nothing.

Read `docs/AUDIO-STANDARD.md` for the shared speech mix. Check `audio.voice` in `studio.local.json` first. When it is `"raw"`, the owner mixes the voice: set no `voice` chain, no denoise and no `loudness` override, and let assembly keep the recorded level (default effects are balanced to it automatically; validation reports the loudness and still enforces the true-peak ceiling). Never offer to level up a raw voice as the default path. Otherwise normalize the voice master to −16 LUFS and validate the finished mix at −16 ±1 LU; generated effect defaults are asset-specific gain values, not loudness targets. Never rewrite existing user cue levels or regenerate valid sounds just to adopt the profile.

Follow docs/CUT-QC.md. Before preparing the dashboard and again after assembly, run `pnpm cuts:sheet <master.cuts.json>`, look at every spectrogram sheet yourself, fix every cut word and check again; say in the review request that this was done. The owner should never be the one who finds a cut word. Never supply listening decisions on behalf of the owner; bound reviews to source/cuts/settings. Horizontal videos have no burned captions but always need approved SRT. B-roll is considered by default only at useful spoken moments; cadence is not a quota. Grade each take independently; YAVG alone does not establish exposure.

## B-roll cards

Every card is glass, light or dark, with lit words and icons. Use it on every edit that has cards; there is no older style to choose. Fields, icon names and limits are in `docs/ENHANCEMENTS.md`.

- **Look:** set `"brollLook"` once for the whole edit. Choose the one closer to the footage, so the cut does not flash: `dark` for a dim room or dark background, `light` for a bright one. The chosen skill or the owner's request decides it first. Render review cards in that look only; the owner can still switch it.
- **Sound:** put `"sound": "auto"` on the cards that deserve one, and add no separate `sfx` cue for the same moment. The sound follows the card if its words or timing change.
- **Words:** one or two per part. The voice carries the sentence.
- **Icons:** name one per part on `keyword`, `problemSolution`, `steps` and `aiWorkflow`, chosen for the meaning.
- **Time:** leave `holdMs` out unless the card must end on a word. On screen a card needs at least about 2.4 s for `keyword` without an icon, `warning` or `humanReview`; 2.8 s for `number` or `stat`; 3.1 s for `beforeAfter`; 3.4 s for `keyword` with an icon, `mythReality`, or two steps; 3.7 s for `problemSolution`; and 4.5 s for three steps or workflow parts. If the spoken moment is shorter, use a simpler card instead of squeezing it.
- **Starting from an older edit file:** remove its `holdMs` values and its `whoosh` and `tick` cues at card times, set `brollLook`, add `"sound": "auto"`, then check that no cards overlap. Leave the original file as it is.

## Cover and thumbnail

The cover and the YouTube thumbnail share one title style: large white uppercase letters with the last line on dark glass. That line is the key word, so end the title on the word that matters and put `|` before it, such as `--title "AI SAVE|POINT"`. Use one to four words on at most three lines; a one-line title sits fully on glass. Shorter lines make bigger letters. Choose a sharp frame with the face clear, add `--closeup` when the face fills the frame, and look at the result at feed size before asking for approval.

## Required editorial reviews

Read docs/EDITORIAL-REVIEW.md. Run takes:review on the original Whisper JSON and 16 kHz mono WAV, with --source naming the actual source video. Selected ranges must cover the segments and snap margins. Every candidate needs a reasoned decision. Assembly requires current takeReview/takeDecisions; unresolved review cases may stay in a preview but block final rendering. Single-word repetitions are candidates, never automatic removals.

A horizontal source rendered into a vertical profile also needs docs/FRAMING-REVIEW.md. Run framing:review on the edit before assembly; it measures the face in each selected shot and writes proof frames. Look at the vertical proof frame for every shot: a face-centred crop of a screen recording keeps the webcam and drops what is being demonstrated. Every shot needs a reasoned decision and a truthful visualReview record of that inspection. Assembly applies framingReview/framingDecisions per shot; unresolved shots render on their measured proposal and keep the master a preview. A single reviewed framing.x for the whole source stays valid. The detector proposes where a face is, never what the frame is about.

Render the final once with `render:final --for-approval`, then look through that encoded video yourself: frames across the whole video, every card and zoom, caption readability, the ending and the measured sound. Write what you checked, and what you could not, in the editing summary. No decision form is needed; pacing:review stays available as an optional aid. The owner then plays the final and approves the captions, cuts and package together with **Approve and release**. Never create human approvals on the owner's behalf. Edited timings require rebuilding, transcribing the new master, a fresh cut-word check and retimed enhancements, not surgery on an exported file.

Earlier media and review records are historical and remain unchanged. Regenerate editorial evidence for each new job. The scripts do not call a cloud model, automatically judge intent or publish.

Product identity: Kraven Video Studio. Tagline: You shoot. AI edits. You approve. Preserve the user’s content branding, paths and approval gates; never add this tagline as a video watermark. See docs/BRANDING.md.

## Starting from a folder

A raw folder path is enough to start an edit. Inspect the supplied folder read-only for local video files. Prefer original recordings and exclude delivered, uploaded, preview and generated media. Use the sole eligible recording or the newest clear take. If the files appear to be a multi-clip sequence or competing takes and intent is ambiguous, present the candidate names and ask which to use. If empty, report that. Keep output in a fresh job under out. Follow the normal source analysis, transcription, take and cut checks. Prepare review.json, playable proxy, hook ranges, cover frames and the cards in the chosen look for the dashboard. Never treat a supplied folder as approval.

## Interactive Review Studio

For vertical shorts, prepare every hook preview, source proxy and review card at **720×1280, constant 24 fps**. Follow the continuous review media naming and framing instructions in the review guide. Keep the final render at its delivery settings.

For every video edit, including edits started entirely in chat, follow [the dashboard handoff](../../../docs/REVIEW-STUDIO.md#chat-started-edits). Open the project in the browser for the owner's edit choices and again for final playback and release. At each handoff run `pnpm review:wait "out/<job>"` in the background; it exits when the owner has saved choices, asked for a change or released. The owner uses **Save choices** and **Approve and release**. Never submit either action for the owner or run the manual release CLI from chat.

Prepare the [review job](../../../docs/REVIEW-STUDIO.md) and run `pnpm review` for video edits. Read the latest saved revision before assembly. Saved draft choices are not the final approval.

When started with an intake.json path, read its rawFolder and instructions (when it has a rawFile, edit that recording only), use the selected skill, and prepare review.json and the review media in that same job directory. Use finalEditedFolder, when supplied, for the approved final delivery. Otherwise use the configured edited folder. Keep working files in the job directory. Treat instructions as editorial preferences. Keep both owner stops.
