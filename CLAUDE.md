# Kraven Video Studio

**You shoot. AI edits. You approve.**

AI-assisted video production toolkit.

For every video edit, including edits started entirely in chat, follow [the dashboard handoff](docs/REVIEW-STUDIO.md#chat-started-edits). Open the project in the browser for the owner's edit choices and again for final playback and release. At each handoff run `pnpm review:wait "out/<job>"` in the background; it exits when the owner has saved choices, asked for a change or released. The owner uses **Save choices** and **Approve and release**. Never submit either action for the owner or run the manual release CLI from chat.

Use the `video-studio` project skill for video work and `video-clear-cache` for render-cache inspection/cleanup. For installation or side-by-side upgrades, use `docs/CLAUDE-INSTALL-PROMPT.md` or `docs/CLAUDE-UPGRADE-PROMPT.md`. Start this project through `Start-Video-Studio.cmd`; tools are installed privately and passed to child processes. See `docs/INSTALLATION.md` for setup and `docs/WORKFLOW.md` for production.

The owner has two stops: choices and wording in the dashboard, then one approval of the finished video that covers captions, cuts and package. Add no other approval request, preview page or sign-off. Nothing is automatically published. Preserve raw files. Full edits support portrait and landscape profiles; real-recording landscape visual acceptance remains pending. Standalone B-roll supports both formats. This project operates independently.


## Installation and public-source preparation

Read root INSTALL.md before setup or upgrades; it is the canonical human/agent protocol. Preserve existing studio, settings, custom assets and media. Use side-by-side updates and pinned tools. Never fabricate owner approvals, publish or configure remotes without explicit authorization. Run check:privacy and check:licenses after changes to distributable source/dependencies; do not copy private paths or project context into this repository.

## B-roll cards

All twelve card types are glass, light or dark. Set `brollLook` for the edit and `"sound": "auto"` on a card, keep one or two words per part, and leave `holdMs` out unless a card must end on a word. Follow "B-roll cards" in the `video-studio` skill and docs/ENHANCEMENTS.md, also when starting from an older edit file.

## Raw-footage noise assessment

When studio.local.json sets audio.voice to "raw", the owner mixes the voice: skip this assessment unless the owner asks for it, and apply no voice chain, denoise or normalization to any edit (docs/AUDIO-STANDARD.md). Otherwise read docs/NOISE-ASSESSMENT.md and run noise:assess on the raw recording before planning an edit; re-run it with --edit once the cut exists. A voice chain must be the chain that assessment verified on that source, named in the edit's noiseAssessment. Do not reuse a chain from another recording or apply one by habit. A high-pass belongs below 60 Hz; noise reaching the voice's fundamental is a room or microphone finding, not a filter problem. The assessment measures and proposes; it never approves a mix and nothing in validation or release consults it.

## Required editorial reviews

Read docs/EDITORIAL-REVIEW.md. Run takes:review on the original Whisper JSON and 16 kHz mono WAV, with --source naming the actual source video. Selected ranges must cover the segments and snap margins. Every candidate needs a reasoned decision. Assembly requires current takeReview/takeDecisions; unresolved review cases may stay in a preview but block final rendering. Single-word repetitions are candidates, never automatic removals.

A horizontal source rendered into a vertical profile also needs docs/FRAMING-REVIEW.md. Run framing:review on the edit before assembly; it measures the face in each selected shot and writes proof frames. Look at the vertical proof frame for every shot: a face-centred crop of a screen recording keeps the webcam and drops what is being demonstrated. Every shot needs a reasoned decision and a truthful visualReview record of that inspection. Assembly applies framingReview/framingDecisions per shot; unresolved shots render on their measured proposal and keep the master a preview. A single reviewed framing.x for the whole source stays valid. The detector proposes where a face is, never what the frame is about.

Render the final once with `render:final --for-approval`, then look through that encoded video yourself: frames across the whole video, every card and zoom, caption readability, the ending and the measured sound. Write what you checked, and what you could not, in the editing summary. No decision form is needed; pacing:review stays available as an optional aid. The owner then plays the final and approves the captions, cuts and package together with **Approve and release**. Never create human approvals on the owner's behalf. Edited timings require rebuilding, transcribing the new master, a fresh cut-word check and retimed enhancements, not surgery on an exported file.

Earlier media and review records are historical and remain unchanged. Regenerate editorial evidence for each new job. The scripts do not call a cloud model, automatically judge intent or publish.
