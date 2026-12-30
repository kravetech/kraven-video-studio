# Validation — 1.2.0

For Interactive Review Studio, run the review unit tests through `pnpm check`. With a private test project, exercise both looks, seek to all cue types, save a corrected transcript and reopen the dashboard. Verify the selected cover, revision comparison, and the unapproved draft outputs described in [the review guide](REVIEW-STUDIO.md).

## Windows runtime patch verification — 2026-11-07

The installer and CI pin Node 24.22.2, verified against the official archive checksum. The downloaded Windows binary has a valid OpenJS Foundation signature. Node 24.20.0 includes the upstream [Windows delayed-task shutdown fix](https://github.com/nodejs/node/pull/61999); older Node 24 versions are refused by production preflight, and Doctor refuses a configured runtime that differs from the installer pin.

The local synthetic redirect/fetch-rejection shutdown regression failed with the libuv closing-handle assertion and native 0xC0000409 exit in 30/30 trials on Node 24.15.0. Node 24.22.2 passed 30/30. This proves the reproduced upstream defect is fixed by the runtime update. The original intermittent smoke event had no symbolized dump, so its association with that race remains an inference.

Post-fix verification passed version/TypeScript, all 107 unit tests without skips, installer safety and 28 storage assertions, five consecutive complete CUDA/Whisper/FFmpeg/render smoke runs, 27 portrait and 24 landscape enhanced delivery checks, and the native Studio loopback/export/shutdown/cache audit. Source privacy and the unchanged 261-package Windows license inventory passed. No automatic retries were added; every planned stability trial had to pass.

Installation-smoke phase and Node/V8/libuv versions are retained in each active/failed job for diagnosis. Successful jobs still remove their disposable cache. The older runtime and original source/configuration are retained privately for recovery and comparison; this is an unreleased local patch, not publication or editorial consent. Code/package fingerprints make earlier render records stale: render and validate again before re-releasing those packages. Existing media and human review files are preserved.

## Historical 1.0.0 baseline evidence

This new repository uses the reviewed stable implementation with fresh source history and release metadata. The release notes identify the immutable new commit and exact archive checksum.

## Feature preservation

Executable renderer, workflow, installer modules, tests, visual presets, dependency lockfile and tool download pins are compared byte for byte with the reviewed source baseline. Product-version metadata and documentation establish the new baseline. CI additionally packages, extracts and verifies every source-archive entry against its manifest and reruns privacy checks on the extracted output. The private release record retains the original source identity and comparison results.

The retained implementation has prior fresh application-install and installer-rerun acceptance on Windows 11 x64/CUDA, model execution, synthetic portrait/landscape rendering and native Studio UI export/shutdown evidence. That evidence is reused only for unchanged implementations and pins. It does not establish a fresh OS image, CPU-only configuration, every GPU/server, real speech accuracy or new human editorial approval.

## Current baseline verification

Local checks on 2026-11-03 passed version/TypeScript and all 104 tests without skips, installer safety plus 28 storage assertions, 27 portrait and 24 landscape enhanced synthetic media checks, and native Studio UI export with loopback listeners, stopped session and removed cache. Source privacy and the installed 261-package license inventory passed. Runtime code and tool/dependency pins match the reviewed baseline.

An initial test run in a deeply nested staging folder hit Windows path limits. A subsequent Studio run exported successfully but Windows refused removal of its nested cache. Failures were retained; the complete unit/installer/media suite passed from a shorter application folder, and Studio export/shutdown/cleanup passed with a short dedicated cache root. These results do not claim a general Windows file-lock fix. Use the short application and dedicated cache layout documented by the installer.

Fresh pinned-tool installation and installer-rerun evidence is reused from the unchanged reviewed implementation; this baseline did not repeat a full tool download or new-server setup. Account login and real-media approval were not repeated.

Before publication, the exact source-installer archive must match its manifest and outgoing commit, extracted-source privacy must pass, and hosted main/tag checks must succeed. The public CI also builds and verifies a source archive. The release notes record final source identity, artifact checksums and hosted results.

## Operator acceptance

Each operator supplies eligible account access and performs installation diagnostics. Real recordings require transcript, synchronization, take/cut/pacing, picture, audio and final-delivery review. Publication does not approve content or switch production. See [INSTALL.md](../INSTALL.md), [known issues](KNOWN-ISSUES.md) and [security boundaries](../SECURITY.md).
