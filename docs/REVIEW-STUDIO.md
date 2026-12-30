# Interactive Review Studio

From the installed studio shell run `pnpm review` and open the private loopback URL it prints. For a fixed local port use `pnpm review --port 4500`. Stop with Ctrl+C. Keep the session URL private. All projects in this installation share one local operator session.

## Prepare a project

Store one `review.json` per direct child of `out/`, such as `out/sample/review.json`. Use a folder name beginning with a letter or number and containing only letters, digits, spaces, underscores, dots or hyphens. Refresh the project list after adding a job. Existing jobs without this file stay outside the dashboard.

Keep the following inputs beside the file. Use simple filenames, without subdirectories or links. Keep working media under `out/` and out of Git.

- A browser-playable MP4 with the source timebase, orientation and full duration. Use a proxy for footage with unsupported audio or video codecs.
- Word-timed source captions, such as the `.captions.json` file from `pnpm transcribe`. Use source times, including pauses.
- JPEG candidates from `pnpm cover` or `pnpm thumbnail`. Use a stable ID per candidate and the actual title and frame time.
- Optionally supply a light and dark MP4 for each card in edit order, rendered via `pnpm broll`. Missing variants use a text mock-up during review.

The example uses fictional filenames. Replace the times and text with reviewed source ranges. Every shot needs at least one timed word. Use project-root paths in the embedded edit for production inputs. Supply the original source FPS for frame checks.

```json
{
  "title": "Starting a sketch",
  "video": "proxy.mp4",
  "transcript": "source.captions.json",
  "sourceFps": "30000/1001",
  "hooks": [
    {"id":"H1","in":2,"out":6,"words":"Where do you start?"},
    {"id":"H2","in":9,"out":14,"words":"One line defines the horizon."}
  ],
  "covers": [
    {"id":"C1","title":"First line","at":3,"file":"C1.jpg"},
    {"id":"C2","title":"The horizon","at":10,"file":"C2.jpg"}
  ],
  "defaultHook": "H1",
  "defaultCover": "C2",
  "edit": {
    "source": "workspace/raw/sketch.mp4",
    "profile": "vertical-1080",
    "brollLook": "dark",
    "segments": [{"label":"Horizon","in":20,"out":32,"words":"Sketch the horizon first."}],
    "broll": [{"atMs":3400,"variant":"keyword","primary":"Horizon","sound":"auto"}],
    "zooms": [{"atMs":300,"durationMs":1500,"scale":1.1}]
  }
}
```

Add an optional top-level `"cards": [{"light":"light.mp4","dark":"dark.mp4"}]` when those assets exist. The edit contains the body only. Each hook is an alternative first shot. The timing origin of every body cue is the start of the body. Supply B-roll, zoom, effect and callout cues in milliseconds. Save shifts them by the chosen hook duration. Preselect manually checked fixed cuts. The studio disables snap and pause tightening for those segments to preserve the selected times. Include actual take review and decision paths before assembly and the required framing evidence for cross-aspect shots.

## Review and save

Select a hook or its play button to audition the opening and body. Use the timeline to check transitions, cards and zooms. Select artwork independently. Switching the glass look applies it across the edit. Correct words under Transcript. A correction follows its source word across alternative cuts. The source player simulates the chosen shots and effects for comparison. Inspect the rendered mix, exact motion, framing, spelling and timing through the normal preview workflow.

Save revision regenerates `revisions/r000001/edit.json`, `captions.json`, `cover.jpg` and `selection.json` together. Reopen a project to resume its latest save. Compare any two revisions or the working edit. To change the input media or candidate list after saving, use a new job folder. Concurrent changes require a reload.

Use the saved edit in [the production workflow](WORKFLOW.md). Its timed text is an unapproved draft. Reassemble after timing changes, verify cut words and inspect spectrograms, transcribe the assembled master and reconcile the corrected words against it. A cover-only revision can use the selected artwork directly. Validate all required editorial and human approvals before delivery.
