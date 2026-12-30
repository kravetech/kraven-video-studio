# Framing review: a horizontal source into a vertical frame

Part of **Kraven Video Studio** — You shoot. AI edits. You approve.

A 16:9 recording cannot become 9:16 without losing most of its width. A 1920×1080 frame keeps **608 × 1080 pixels** — 32% of the picture. Something has to be thrown away, and which 68% goes is an editorial decision, not an arithmetic one.

This review measures where the face is in every selected shot, proposes a crop anchor per shot, and renders a proof frame of what that crop would actually produce. It never chooses the framing, never edits the edit file and never records an approval.

Detection is local: a pinned OpenCV frontal-face cascade evaluated in plain JavaScript. No Python, no native module, no cloud model, no network at render time.

## 1. Measure the shots

```powershell
pnpm framing:review out/edits/<name>.edit.json --out out/editorial/<name>.framing-review.json
```

The edit must already name its `source`, `profile` and `segments`; only the selected segments are sampled. Options: `--sample-fps` (default 2), `--detect-width` (default 960), `--min-neighbors` (default 3), `--proof <dir>` (default `<review>-proof`).

Coverage below 50% at the sampling width triggers one automatic retry at the source width. A face that is small in the frame — a picture-in-picture camera over a screen recording is the usual reason — falls under the cascade's 24-pixel window once the frame is scaled down, and the retry is cheaper than a framing decision made on no evidence.

Every shot produces one candidate, with its measurements kept on the candidate so the proposal can be checked rather than trusted:

| Kind | What it means |
| --- | --- |
| `anchor` | A steady, frame-filling face. A static anchor is proposed. |
| `low-coverage` | A face was found in too few samples to propose anything. A turned head, a dark frame and nobody on camera all look like this. |
| `multi-face` | More than one face. The detector cannot tell which one the shot is about. |
| `face-inset` | The face is too small a share of the frame to be its subject. Anchoring on it would keep the pixels around the face and drop whatever is being demonstrated. |
| `drift` | The subject moves further than one static anchor can hold. Consider splitting the segment. |

## 2. Look at the proof frames

Two pictures per shot, because a crop cannot be judged from numbers:

- `f-00N-source.jpg` — the source frame with the detected face (green) and the proposed crop window (red) drawn on it.
- `f-00N-vertical-1080.jpg` — the vertical frame that window actually produces.

Inspect the vertical one for every shot. A proposal can be geometrically correct and editorially wrong: a face-centred crop of a screen recording keeps the webcam and discards the document, which is the opposite of what the shot is for.

## 3. Record decisions

```json
{
  "reviewSha256": "COPY_ACTUAL_REVIEW_SHA256",
  "decidedBy": "Actual editorial reviewer",
  "visualReview": {"status": "complete", "notes": "Record the actual proof-frame inspection and any limitations."},
  "decisions": [
    {"id": "f-001", "decision": "accept", "reason": "Describe what the crop keeps and why that is the shot."},
    {"id": "f-002", "decision": "adjust", "x": 0.28, "reason": "Explain the anchor you chose instead."},
    {"id": "f-003", "decision": "fit", "reason": "Explain why the whole width has to stay."}
  ]
}
```

- `accept` — render this shot on the measured anchor.
- `adjust` — render on your own `x` (and optional `y`), 0 to 1 across the slack the crop has.
- `fit` — letterbox this shot instead of cropping it.
- `review` — unresolved. The shot renders on its measured proposal, the master stays a preview, and final rendering is refused.

Every candidate needs one unique decision and a reason. `visualReview` is required, as it is for pacing: a framing decision without a recorded inspection of the picture is not a decision. A decision is a proposal, not a human approval.

```powershell
pnpm framing:review --check <framing-review.json> <framing-decisions.json> --report framing-decisions.md
```

## 4. Assemble

Set `framingReview` and `framingDecisions` in the edit JSON. Assembly then applies the reviewed anchor **per shot** instead of one anchor for the whole source.

```json
{
  "profile": "vertical-1080",
  "framingReview": "out/editorial/<name>.framing-review.json",
  "framingDecisions": "out/editorial/<name>.framing-decisions.json"
}
```

A single static `"framing": { "mode": "fill", "x": 0.5 }` remains valid and unchanged for anyone who has already reviewed one anchor by eye; preflight names the alternative rather than forcing it. Cross-orientation assembly still refuses to run with neither.

Candidates bind to segments by their exact source range, so a moved, inserted or reordered segment fails loudly instead of inheriting another shot's framing. Changing the footage invalidates the review. Regenerate it; do not edit an old one.

## What this does not do

- **It does not pan or track within a shot.** One reviewed anchor per shot, deliberately. Per-frame tracking jitters, and a wandering frame is harder to review than a fixed one. A subject who moves too far is reported as `drift` for you to split or re-frame.
- **It does not know what a shot is about.** It finds faces. A face is where a person is, not what the frame is for.
- **It does not judge a frontal-face cascade's blind spots away.** Profile views, steep angles, heavy backlight and motion blur reduce coverage; that shows up as coverage, and low coverage becomes your decision.
- **It does not approve anything.** No script here writes a decision, an approval or a release.

## Resolution

Output stays **1080 × 1920**. The constraint is the source: a 9:16 crop of a 1920×1080 frame is 608 px wide and is upscaled 1.78× to fill the frame, which is visibly soft on faces and screen text. Record landscape at 3840×2160 and the same crop is 1215 px — a slight downscale instead, with room to re-anchor without losing resolution.

| Landscape source | 9:16 crop available | To 1080×1920 |
| --- | --- | --- |
| 1920 × 1080 | 608 × 1080 | 1.78× up — soft |
| 2560 × 1440 | 810 × 1440 | 1.33× up |
| 3840 × 2160 | 1215 × 2160 | 0.89× down — recommended |

Rendering 2160 × 3840 does not add detail the footage never had; it triples render time and file size for an upscale.
