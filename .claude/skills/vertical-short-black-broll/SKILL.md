---
name: vertical-short-black-broll
description: Edit a vertical talking-head short with black or dark glass B-roll cards. Use when the requested short calls for black B-roll.
---

# Vertical short with black B-roll

Run the sibling [vertical-short-light-broll workflow](../vertical-short-light-broll/SKILL.md), including its cut-word check. Apply the KVS dark glass renderer with `"brollLook": "dark"` in the edit. Each card inherits this setting unless it has its own `look`. Set any overriding card look to dark for the requested cards. For standalone B-roll set `"look": "dark"` on each cue. Keep the speaker footage in its original color.

Render only dark review cards, and inspect a frame from each card in the final. Present the independent [hook and cover choices](../../../docs/WORKFLOW.md#hook-and-cover-choices) and carry the owner's selections through the standard short workflow.

## Starting from a folder

A raw folder path is enough to start an edit. Inspect the supplied folder read-only for local video files. Prefer original recordings and exclude delivered, uploaded, preview and generated media. Use the sole eligible recording or the newest clear take. If the files appear to be a multi-clip sequence or competing takes and intent is ambiguous, present the candidate names and ask which to use. If empty, report that. Keep output in a fresh job under out. Follow the normal source analysis, transcription, take and cut checks. Prepare review.json, playable proxy, hook ranges, cover frames and the dark cards for the dashboard. Never treat a supplied folder as approval.

## Interactive Review Studio

For vertical shorts, prepare every hook preview, source proxy and review card at **720×1280, constant 24 fps**. Follow the continuous review media naming and framing instructions in the review guide. Keep the final render at its delivery settings.

For every video edit, including edits started entirely in chat, follow [the dashboard handoff](../../../docs/REVIEW-STUDIO.md#chat-started-edits). Open the project in the browser for the owner's edit choices and again for final playback and release. At each handoff run `pnpm review:wait "out/<job>"` in the background; it exits when the owner has saved choices, asked for a change or released. The owner uses **Save choices** and **Approve and release**. Never submit either action for the owner or run the manual release CLI from chat.

Prepare the [review job](../../../docs/REVIEW-STUDIO.md) and run `pnpm review` for video edits. Read the latest saved revision before assembly. Saved draft choices are not the final approval.

When started with an intake.json path, read its rawFolder and instructions (when it has a rawFile, edit that recording only), use the selected skill, and prepare review.json and the review media in that same job directory. Use finalEditedFolder, when supplied, for the approved final delivery. Otherwise use the configured edited folder. Keep working files in the job directory. Treat instructions as editorial preferences. Keep both owner stops.
