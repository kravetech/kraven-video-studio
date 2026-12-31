# Noise assessment

Part of **Kraven Video Studio** — You shoot. AI edits. You approve.

Skip this when `studio.local.json` sets `audio.voice` to `"raw"`, unless the owner asks for it: no proposed chain can be applied there. Otherwise run it on the raw recording before planning the edit. It answers one question with measurements instead of habit: **is there a band in which the room is close to or above the voice, and would a filter there cost the voice anything?**

```bash
pnpm noise:assess <video> [--edit edit.json] [--out report.json]
```

It writes an assessment record to `out/assessments/<name>.noise.json` and prints the comparison. It never modifies the recording, never writes next to it, and never applies anything to an edit. Copying the proposed chain into the edit file is a separate, human act.

## What it measures

Speech and room tone are found by level, from the recording itself:

- The whole file is measured in 20 ms windows, per octave band, by one ffmpeg pass per band.
- **Speech** is every window within 12 dB of the 95th-percentile window level.
- **Room tone** is every window within 6 dB of the 5th-percentile level, in runs of at least 300 ms, with 120 ms trimmed from each end so word tails and breaths do not bleed in.
- Each band is summarised by the **energy mean of the middle 80% of its windows**. A plain RMS over a selection is set by its loudest moments, so one table bump decides the answer for a whole recording. A plain median is not an energy measure and reads 1–2 dB low below 120 Hz, where a 20 ms window holds less than one cycle and its level swings with phase. The record keeps `medianDb` and `rmsDb` beside `levelDb` so the difference is visible.
- Bands are split by a cascaded 2-pole high-pass and low-pass pair, flat between the corners and 24 dB/octave outside them. A biquad `bandpass` at Q below 1 has band-dependent insertion loss, which makes bands incomparable.

Measured against a direct `astats` RMS over identical ranges, the windowed figures agree within 0.2 dB from 250 Hz up and read 1.4–2.3 dB lower at 20–60 Hz, which is the trimming working as intended on the band whose windows fluctuate most.

## Band verdicts

| Verdict | Meaning |
| --- | --- |
| `room-louder` | The room is at or above the voice in this band. This is where a filter earns its place. |
| `narrow` | Under 8 dB of margin (`--min-margin`). |
| `clear` | The voice stands well above the room here. A denoiser would work on this band for nothing. |
| `negligible` | The band is more than 20 dB below the room's own broadband level, so it holds under 1% of the room's energy and is not what you hear, whatever its margin looks like. |
| `unmeasured` | Above this source's sample rate. |

The `negligible` verdict matters: a recording with almost nothing below 60 Hz has a meaningless margin down there, and without that gate it would be told to high-pass silence.

## Room-tone regimes

Wordless runs are grouped by level into up to three regimes. Broadband level is the obvious grouping and often the wrong one — two camera positions can sit 4 dB apart broadband while differing 15 dB at 20–60 Hz, because a fan is nearly all rumble. Every band is tried and the split that separates most clearly is kept; the record names which measurement separated them (`separatedBy`). Several regimes mean the hiss steps at every cut between them, which is usually more audible than the noise itself.

## What it proposes, and what it refuses to

A high-pass is proposed only for broken bands that are contiguous from the bottom **and stop below 60 Hz**, with the corner strictly above the broken band's top edge (so 20–60 Hz gives 80 Hz, never 60 Hz, whose transition region would reach into the band above). Corners above 120 Hz are never proposed at all.

If the room is close to the voice at 60 Hz or higher, that is reported, not filtered: those bands carry the fundamental, so a corner high enough to reach them thins the voice. That trade-off belongs to the owner. The honest fix is the room or the microphone.

A denoiser is added only when the high-pass alone leaves under 14 dB of broadband margin, or leaves the regimes more than 4 dB apart. `nr` stays at the reviewed 12: on real footage, raising it to 20 bought 0.3 dB while raising artefact risk.

## How the proposal is checked

The proposed chain is measured, not asserted:

- **Bands clear of the corner** (from 1.5 × the corner upward) must come back within 1 dB or the proposal is marked `needs-review` and should not be used. On real speech an 80 Hz corner measures under 0.5 dB there.
- **The band straddling the corner** (60 Hz to 1.5 × the corner) is expected to pay a price. It is reported as a measured cost, not hidden behind a pass: an 80 Hz corner costs 0.3–0.7 dB at 60–120 Hz on real speech.
- **The chain must measurably help.** If it removes less than 1 dB of room tone from every regime it is discarded and the verdict returns to `clean`. A tool that always finds something to filter is worse than no tool.

A chain can measure *worse* than no chain, and one real phone recording in this project does: an 80 Hz high-pass made its room tone 1.9 dB louder. The parts of that recording sum to more than the whole, so its sub-80 Hz content is partly cancelling the rest and removing it uncovers energy instead of taking energy away. This is why the chain is measured rather than assumed to help, and why a negative result is reported in those words.

## With an edit

`--edit <edit.json>` adds the room tone inside each planned shot and where it steps between them. Two things are reported and never conflated:

- `roomTone` — a detected wordless run actually inside the shot. Only this measures the room.
- `quietest` — the quietest 300 ms in the shot whatever it is. In a shot of continuous speech this is a dip between words and still carries voice.

Comparing one shot's pause against another shot's speech dip is how a camera position gets wrongly accused of being noisy. Short-form shots are often continuous speech with no pause at all, so the assessment says how many shots it could actually measure and leaves the rest to your ears.

## Exit codes and status

`clean` and `proposed` exit 0; `needs-review` and `inconclusive` exit 1; a failure exits 2. `inconclusive` means speech and room tone could not be separated by level — continuous speech throughout, a music bed, or no speech.

## What this is not

Band energy is not a listening test. These numbers establish where the room sits against the voice. Whether a denoiser warbles on breaths or word tails is a listening judgement and stays with the owner, as does whether the result sounds like the person who was recorded. The assessment proposes a starting point; it does not approve a mix, and `pnpm validate` and `pnpm release` do not consult it.

See [Audio standard](AUDIO-STANDARD.md) for the delivery mix and [Workflow](WORKFLOW.md) step 1 for where this sits.
