# Voice and sound-effect standard

Part of **Kraven Video Studio** — You shoot. AI edits. You approve.

The `speech-soft-v3` house profile lives in `src/audio/standard.ts`. Master assembly, effect playback and finished-package validation import that same source. Both video orientations use it.

| Setting | House value |
| --- | --- |
| Voice-master normalization | −16 LUFS integrated, two-pass analysis |
| Finished mix acceptance | −16 LUFS ±1 LU, measured after effects and AAC encoding |
| Voice mastering true-peak ceiling | −1.5 dBTP |
| Finished-file maximum true peak | −1 dBTP |
| Working audio rate | 48 kHz |
| Included whoosh gain | 3 |
| Included hit gain | 1 |
| Included tick gain | 1 |
| Premium set gain (glide, tap, land, latch, resolve) | 1 |

The gain values multiply each included asset's amplitude; they are not LUFS values or universal effects standards. Different replacement sound files can have different loudness at the same gain. Preserve valid assets, audition replacements with dialogue and revalidate the complete mix. A deliberate per-cue volume overrides the default; zero remains a mute. Existing cue files are not rewritten. The default gain applies to cues that omit volume.

## Raw voice: the owner mixes

An owner who levels and processes the voice by hand can keep the recorded sound, for every edit or for one:

- **Every edit:** `"audio": { "voice": "raw" }` in `studio.local.json`. Missing or `"standard"` keeps the house normalization; any other value is refused rather than guessed.
- **One edit:** `"loudness": { "normalize": false, "reason": "..." }` in the edit file. The reason is required.

With the voice left raw:

- No voice chain and no normalization are applied. Under the `raw` setting, preflight and assembly refuse an edit that sets `voice` or `"loudness": { "normalize": true }`; change the setting for a recording the owner wants processed.
- Assembly still measures the master and records its level, the reason and the policy in the cut list (`loudness.measuredLufs`).
- **Default effect gains follow the voice.** The defaults above are balanced against a voice at −16 LUFS, so under a raw voice they are scaled by the same gap, 10^((measured − (−16))/20): at −34 LUFS that is ×0.126, whoosh 0.38 and tick 0.13. Preview and final renders apply the same factor. Explicit per-cue volumes are reviewed decisions and are never rescaled.
- **Validation reports the loudness instead of enforcing it** (`audio: loudness left to the owner`), because the delivered file is not the file that will be published: the owner's own pass comes after. The level must still be measurable. The cut list that records the choice is a fingerprinted render input, so it cannot be changed after rendering without failing validation.
- **The true-peak ceiling is still enforced.** Clipping is damage whoever mixes afterwards. A raw voice rarely comes near it.
- **A peak trim is the owner's decision.** When a raw take does reach the ceiling, the owner may choose a fixed attenuation: `"loudness": { "trimDb": -0.5, "trimReason": "..." }` in the edit. It is plain gain on the whole master, no compression or limiting, attenuation only and at most 6 dB, so the recording keeps its dynamics and speech-to-room gap. The reason records who decided it; the cut list carries the trim. Never add one without the owner's words, and never use it to level a quiet voice.

Why this exists: on quiet takes (around −34 LUFS with −15 dBFS peaks), reaching −16 LUFS needs about +18 dB, which two-pass `loudnorm` cannot apply linearly without exceeding the peak ceiling. It falls back to its dynamic mode, which rides the gain up in every pause. Measured on one such recording, the pauses rose 2.5 dB more than the speech broadband and 4.8 dB more at 4–8 kHz, which is heard as hiss between words. Leveling by hand with plain gain and a peak limiter keeps the recording's own speech-to-room gap.

For the owner's own pass, `ffmpeg -i <final>.mp4 -af ebur128 -f null -` measures the finished mix; most platforms turn loud uploads down and do not turn quiet ones up.

## Standard voice

Any high-pass or denoise applied to the voice comes from a measured [noise assessment](NOISE-ASSESSMENT.md) of that recording, not from a chain reused from another take. Normalize the voice master first. Add the restrained effects, then validate the finished mix. If a mix exceeds the delivery window or peak ceiling, adjust the mix and render again. Do not normalize every effect to the speech loudness, blanket-compress the final mix or rely on platform playback normalization. The validator measures the combined output; a compliant voice track alone does not establish a compliant finished file. Existing EQ/compression choices, cut timing, captions and B-roll placement remain independent of this profile.

This is a speech-led house choice, not a claim that all platforms use −16 LUFS. [Apple's audio guidance](https://podcasters.apple.com/support/893-audio-requirements) recommends approximately −16 LKFS ±1 and a maximum true peak of −1 dBFS for podcast delivery. [AES guidance](https://aes.org/resources/audio-topics/loudness-project/loudness-normalization/) distinguishes content types and describes −18 LUFS for speech/assorted streams. Distribution specifications differ. The house profile uses the Apple-style level as a practical baseline for restrained spoken-content videos; it is not a music, broadcast or theatrical delivery preset.

## Listening

Integrated loudness and peak checks do not establish intelligibility or subjective balance. Audition dialogue and effects on headphones and a phone speaker. Keep effects below the explanation in perceived prominence, and reduce or omit an effect if it masks speech.

Earlier −14 LUFS renders and approved packages are retained unchanged. A new release under this profile requires a new render and validation; audio-source/profile hashes participate in render provenance. Never fabricate a historical render record or reuse an approval for a changed mix.

The asset-specific profile uses whoosh 3, hit 1 and tick 1, with explicit per-cue gains allowed from 0 to 4. These reviewed defaults do not establish subjective balance on replacement assets; listen and validate the final encoded mix. Older gains and delivered files are not rewritten.
