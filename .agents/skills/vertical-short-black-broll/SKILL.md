---
name: vertical-short-black-broll
description: Edit a vertical talking-head short with black or dark glass B-roll cards. Use when the requested short calls for black B-roll.
---

# Vertical short with black B-roll

Run the sibling [vertical-short workflow](../vertical-short/SKILL.md), including its cut-word check before preview. Apply the KVS dark glass renderer with `"brollLook": "dark"` in the edit. Each card inherits this setting unless it has its own `look`. Set any overriding card look to dark for the requested cards. For standalone B-roll set `"look": "dark"` on each cue. Keep the speaker footage in its original color.

Render the preview with the edit file and inspect a frame from each card. Present the independent [hook and cover choices](../../../docs/WORKFLOW.md#hook-and-cover-choices) and carry the owner's selections through the standard short workflow.

## Interactive Review Studio

Prepare the [review job](../../../docs/REVIEW-STUDIO.md) and run `pnpm review` for video edits. Read the latest saved revision before assembly. Keep draft edits and timed corrections separate from transcript, listening and release approvals.
