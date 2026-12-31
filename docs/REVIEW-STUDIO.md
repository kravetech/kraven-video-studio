# Interactive Review Studio

From the installed studio shell run `pnpm review` and open the private loopback URL it prints. For a fixed local port use `pnpm review --port 4500`. Stop with Ctrl+C. Keep the session URL private. All projects in this installation share one local operator session.

**Projects** is the home page. It groups work by who acts next: **Needs you**, **With your assistant**, and **Released**, with the newest five shown in each group and **Show all** for the rest. **Needs you** is never shortened. Archived projects are on their own tab. **New edit** lists the newest recordings from the configured raw folders; pick one or paste a folder or video path, choose a style, and start Claude or Codex, or copy the prompt into a chat you have open. The page opens the project by itself when the choices are ready.

A project has two steps, and shows one at a time:

1. **Choose:** hook, cover, card look and wording, then **Save choices**. Unsaved choices survive moving between pages and reloading the tab. **Earlier versions** brings back a previous save.
2. **Approve:** play the finished video, then **Approve and release**, or **Ask for a change** and describe it with video times. Approving a video that was not played through asks for a second press.

The page updates itself; there is nothing to refresh. **Archive** only moves a project out of the way, onto the **Archived** tab, and is reversible. The System theme follows the device appearance. Light and Dark override it independently of card rendering.

## Your first edit

1. Install KVS using the [Windows installation guide](../INSTALL.md). From PowerShell in the installed project folder run `. ./Start-Video-Studio.ps1 -Shell`, then `pnpm review`. Open the local address printed in the terminal.
2. In **Projects → New edit**, select a recent recording or paste the path to a raw video or folder. Select **Vertical short** with light or black B-roll cards for a portrait short. Use **General edit** for other lengths or formats. Add the audience, target duration and any moments to keep. Set the optional output folder if you want a specific destination.
3. Choose **Start with Claude**, **Start with Codex**, or **Use a chat I have open** and paste the generated prompt into your session. For example, an editing brief could say “Make a 45-second portrait short for new users. Keep the demonstration and offer two openings.”
4. When the project appears under **Needs you**, audition the hooks, inspect the cover and card options, then select **Save choices**. The assistant can now render and validate that revision.
5. Open the finished preview, play it with sound, and check the cover and captions. Use **Ask for a change** with a timestamp to return it to the assistant. Review the revised video when it is ready. Select **Approve and release** when satisfied, then copy the delivery folder from the project.

### Process flow

```mermaid
flowchart TD
    A[Raw video or folder] --> B[Choose style and write brief]
    B --> C[Assistant prepares review options]
    C --> D[Owner saves hook and cover choices]
    D --> E[Assistant renders and validates]
    E --> F[Owner watches finished video]
    F -->|Ask for a change| E
    F -->|Approve and release| G[Delivered files and folder link]
```

Starting in chat follows the same review process. In Claude, invoke the style with `/vertical-short-light-broll`, `/vertical-short-black-broll` or `/video-studio`. In Codex use the corresponding `$vertical-short-light-broll`, `$vertical-short-black-broll` or `$video-studio` skill. Include the raw path and instructions, then use the dashboard for both owner decisions.

## Prepare a project

Store one `review.json` per direct child of `out/`, such as `out/sample/review.json`. Use a folder name beginning with a letter or number and containing only letters, digits, spaces, underscores, dots or hyphens. A new job appears by itself. Existing jobs without this file stay outside the dashboard.

Keep the following inputs beside the file. Use simple filenames, without subdirectories or links. Keep working media under `out/` and out of Git.

- A browser-playable MP4 with the source timebase, orientation and full duration. Use a proxy for footage with unsupported audio or video codecs.
- Word-timed source captions, such as the `.captions.json` file from `pnpm transcribe`. Use source times, including pauses.
- JPEG candidates from `pnpm cover` or `pnpm thumbnail`. Use a stable ID per candidate and the actual title and frame time.
- Optionally supply an MP4 for each card in edit order, rendered via `pnpm broll`. Render only the look the edit uses (`brollLook`, set by the chosen skill). The other look shows a text mock-up; if the owner switches to it, the final render uses it.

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

Add an optional top-level `"cards": [{"dark":"dark.mp4"}]` when those assets exist; `light` and `dark` are each optional. The edit contains the body only. Each hook is an alternative first shot. The timing origin of every body cue is the start of the body. Supply B-roll, zoom, effect and callout cues in milliseconds. Save shifts them by the chosen hook duration. Preselect manually checked fixed cuts. The studio disables snap and pause tightening for those segments to preserve the selected times. Include actual take review and decision paths before assembly and the required framing evidence for cross-aspect shots.

## Chat-started edits

1. Build the review job under `out/<job>` after the normal editorial checks. Use the installed `kvs-review` launcher to obtain a live session URL (on Windows its `open.ps1 -NoBrowser` returns that URL). If unavailable, start `pnpm review` in the studio shell. Open `<session-url>#job=<URL-encoded job name>` in the owner's browser and include the link in chat. Then run `pnpm review:wait "out/<job>"` in the background, so the owner never has to report back in chat. It exits with `{"event":"revision",...}` when choices are saved. Use that revision's edit, captions and cover for assembly.
2. Assemble the saved revision, run the word and cut-edge checks, render once with `--for-approval`, look through that final and validate the package. Do not ask the owner anything in between and build no separate preview page. From the studio shell, run `pnpm review:package "out/<job>" "<validated package>" --upload-dir "<configured For Upload folder>"`. Reopen the same project link and run `pnpm review:wait` again in the background. The owner plays the final and chooses **Approve and release** or **Ask for a change**. On `"changes"`, read the note, make the change, check any moved edge, render again and prepare the package again; on `"revision"`, start from the newly saved choices; on `"released"`, confirm delivery. That one click approves the captions, cuts, cover, post and package, and calls the verified package promotion. The page lists the caption lines with a play button at each cut, the cover and the post copy, so everything it covers can be checked there. Report delivery only after confirming the release manifest and destination. A new revision or validation requires preparing and reviewing the package again.
3. If the browser cannot be opened, give the owner the live project link and pause there. Chat messages, saved choices and `review:wait` output do not authorize final delivery. If your tool cannot run a background command, ask the owner to tell you when they have acted. A dashboard started before an update keeps its old server code, so restart it.

## Continuous review media

For smoother review of a long source, encode each hook followed by the body segments as a single browser-compatible MP4 directly from the raw footage. For vertical shorts, use 720×1280 at constant 24 fps for every hook preview and the source proxy. Apply the approved framing, use one-second keyframe intervals and retain dialogue. Encode the matching playback card for each rendered look as `card-<project version>-<look><zero-based index>-720p24.mp4` beside review.json. Other profiles retain their source orientation, resolution and frame rate. Final renders use the delivery profile. The player adds the interactive card, zoom and sound layers. Store the file beside review.json as `cut-<project version>-<hook ID>.mp4` using the version returned by the project endpoint. The player uses the source proxy for hooks without a matching encode.

## Review and save

Select a hook or its **Play** button to audition the opening and body. The arrows step from cut to cut, and the timeline shows cuts, cards and zooms. Select artwork independently. Switching the card look applies it across the edit. Correct words under **Wording**. A correction follows its source word across alternative cuts. The source player simulates the chosen shots and effects for comparison. The rendered mix, exact motion and timing are reviewed on the final video.

**Save choices** creates the next revision and regenerates `revisions/r000001/edit.json`, `captions.json`, `cover.jpg` and `selection.json` together. Saving unchanged choices keeps the current revision, so a prepared final stays ready. Reopen a project to resume its latest save. To change the input media or candidate list after saving, use a new job folder. Concurrent changes require a reload.

Use the saved edit in [the production workflow](WORKFLOW.md). Its timed text is an unapproved draft. Reassemble after timing changes, verify cut words and inspect spectrograms, transcribe the assembled master and reconcile the corrected words against it. A cover-only revision can use the selected artwork directly. The owner's final approval covers that text.

A brief (`intake.json`) holds the skill, `rawFolder`, an optional `rawFile` when one video was picked, the instructions and an optional final edited folder. Change requests are kept in `changes/`, the assistant's pickup record in `assistant.json`. None of these is an approval.
