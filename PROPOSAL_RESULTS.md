# SeaLink compression study

**At a 10 KB limit, the proposed encoder found 24 more small swimmers than a uniform JPEG baseline at nearly the same cost.** The two methods averaged 8.70 and 8.52 KB per frame. At the 25 KB default, SeaLink reduced the original files by 91.82% and matched the receiver's small-swimmer recall on the original JPEGs.

[Open the Lab](https://sealink-maritime-live.vercel.app/#lab) · [Open Mission control](https://sealink-maritime-live.vercel.app/mission/) · [Download the aggregate results](https://sealink-maritime-live.vercel.app/research/proposal_val_fast.csv)

The [follow-up study](NETWORK_RESULTS.md) tests automatic budgets, progressive JPEG, additional source videos, preview recovery and time to result. The tables below retain the original compression experiment for comparison.

## What the proposal asked

Sections 1–3 and the literature comparison ask whether allocating more bits to likely swimmers improves small-person recall at comparable bitrate under weak network conditions. The proposal sets no numerical compression target. The test therefore compares actual bytes per frame and recall. For the same frame cadence, the ratio of mean frame sizes equals the ratio of application bitrates.

ROI-v3 uses the proposed priority P = 0.5 × (1 − confidence) + 0.5 × (1 − area / largest candidate area). Every detected box gets full coverage when tile encoding fits. Higher priority expands the surrounding margin. Regions snap to a 64 × 64 grid, so different margins can sometimes select the same tiles. The encoder tries different background resolutions and JPEG qualities, packs the selected tiles separately and counts the header and tile positions. When no tiles fit, it uses a whole-frame fallback. The implementation uses browser JPEG frames and a simulated link. The original plan mentioned FFmpeg and a Python network simulator. FFmpeg prepared the website movies separately.

## Results on 40 labeled SeaDronesSee photos

The 40 original JPEGs totaled 9,873,919 bytes and averaged 246.85 KB. Of 196 labeled swimmer instances, 167 met the small-object rule. Before any additional compression the receiver found 155 swimmers, including 130 small swimmers. The same individual can appear in multiple frames.

| Limit | Method | Mean KB | Saved vs input | Small swimmers found | Small recall | Overall recall | Precision |
|---|---|---:|---:|---:|---:|---:|---:|
| 10 KB | ROI-v3 | 8.70 | 96.47% | 126 / 167 | 75.45% | 73.98% | 83.82% |
| 10 KB | Matched ABR | 8.52 | 96.55% | 102 / 167 | 61.08% | 59.69% | 76.97% |
| 15 KB | ROI-v3 | 12.32 | 95.01% | 124 / 167 | 74.25% | 74.49% | 82.49% |
| 15 KB | Matched ABR | 12.00 | 95.14% | 111 / 167 | 66.47% | 64.29% | 75.45% |
| 25 KB | ROI-v3 | 20.20 | 91.82% | 130 / 167 | 77.84% | 78.06% | 84.53% |
| 25 KB | Matched ABR | 19.76 | 92.00% | 118 / 167 | 70.66% | 72.45% | 79.33% |

At 25 KB, ROI-v3 sent 807,829 bytes and found 153 swimmers with 28 false alarms. The previous ROI-v2 used 846,254 bytes and found 149 with 34 false alarms. ROI-v3 saved 4.54% over ROI-v2 and found four more swimmers. At 15 KB the older method found one more swimmer than ROI-v3. The differences reflect both the new margin policy and changes to the JPEG ladder.

The matched baseline searches JPEG quality for the largest usable scale within each ROI frame's payload. It has no access to scout boxes or labels. Discrete quality settings leave some bytes unused. ROI-v3 used 2.15%, 2.63% and 2.21% more total bytes than matched ABR at 10, 15 and 25 KB respectively. The CSV also gives the original ABR and ROI-v2 at each common cap. All 480 encodings reconstructed within budget.

## What did we add?

Keeping important regions clear has been studied before. [Kiefer and Zell](https://arxiv.org/abs/2301.11650) propose regions for maritime UAV imagery. [AccMPEG](https://arxiv.org/abs/2204.12534) adapts video quality for analytics. [DDS](https://people.cs.uchicago.edu/~junchenj/docs/DDS-Sigcomm20.pdf) lets the server request more detail. We use existing YOLO and JPEG implementations.

The engineering contribution here is a sender that fits the sea background, selected swimmer tiles and their positions into one bounded message. The receiver gets the reconstructed picture and runs its own detector. It needs no second request to recover detail. This matters when a round trip costs time and the drone has a small allowance per frame. The specific evidence is how many labeled swimmers remain detectable for the bytes actually sent.

In the [milestone comparison](results/milestone_comparison_table.csv), ROI-v1 exceeded the allowance on an average of 44.67 of 150 frames per trace. The [ten-trace Python comparison](results/s3_summary.csv) then found ROI-v2 over budget on zero frames on average, with 78.7% recall at 57.47 KB versus 71.9% at 68.40 KB for ABR. The browser experiment uses different frames, detector settings, packet sizes and encoding choices. Compare methods within the same table.

## Can a stronger baseline or simpler rule do as well?

We ran two [additional controls](results/margin_val_fast.csv) on the same photos. ABR-full uses the same uniform JPEG search as matched ABR but can spend the entire cap. Fixed uses the ROI-v3 encoder with half the available padding around every box. Only the margin rule changes for Fixed.

| Limit | ROI-v3 | ABR-full | Fixed padding |
|---|---:|---:|---:|
| 10 KB | 126 at 8.70 KB | 99 at 9.78 KB | 127 at 8.71 KB |
| 15 KB | 124 at 12.32 KB | 114 at 14.71 KB | 127 at 12.32 KB |
| 25 KB | 130 at 20.20 KB | 124 at 24.39 KB | 130 at 20.15 KB |

Each cell gives small matches out of 167 and mean payload per frame. At 10 KB, ROI-v3 found 27 more small instances and used 11.02% fewer bytes than ABR-full (348,106 versus 391,206). The [per-photo rows](results/margin_val_fast_frames.csv) include the repeated ROI-v3 run. The tile approach consistently beat the two uniform comparisons in aggregate. Fixed tied or slightly beat adaptive margins. We cannot credit the priority formula for the gain. The results also show that increasing the limit from 10 to 15 KB does not guarantee better detection.

## How robust is the gain?

| Limit | More / equal / fewer small detections per frame vs matched ABR | Small recall difference | 95% paired frame bootstrap interval |
|---|---:|---:|---:|
| 10 KB | 12 / 27 / 1 | +14.37 percentage points | +6.29 to +23.53 |
| 15 KB | 11 / 26 / 3 | +7.78 percentage points | +2.01 to +13.70 |
| 25 KB | 11 / 28 / 1 | +7.19 percentage points | +2.99 to +12.12 |

Each interval resamples the 40 paired photos 10,000 times. The intervals describe sensitivity to the selected photos. Correlated frames from one flight can make them too narrow. The 3.5% cutoff follows the project's dataset sampling rule, applied here per swimmer to the longest box side relative to the image's longest side. It is an operational definition chosen for this evaluation. The receiver uses confidence 0.25 with one-to-one matching at intersection over union of at least 0.50. The scout threshold is 0.10. All frames were processed, including the six the default Mission control scout gate would have held. With that gate, overall ROI-v3 recall at 25 KB is 77.55%.

## Weak-link analysis

At 0.5 Mbps plus 250 ms delay, ROI-v3 at 10 KB took an estimated 389.2 ms per frame versus 386.3 ms for matched ABR. At 25 KB those estimates were 573.1 and 566.1 ms. They exclude computation, protocol overhead and retransmissions.

With independent 10% application-chunk loss, a complete frame arrives with probability 0.9 raised to its number of 12,000-byte chunks. Weighting each frame's correct detections by that probability gives expected small-swimmer recall of 67.90% vs 54.97% at 10 KB and 62.52% vs 56.99% at 25 KB. These are analytical expectations under the app's simulated loss rule. A 10 KB frame always fits in one chunk, which can make the smaller cap preferable on a lossy link.

## Presentation sequence

1. Open the Lab, run Compare at 25 KB with zero loss and turn on **Show priority tiles**. Explain the background, detail and header bytes. The illustrative sample has three visible swimmers and the model can propose duplicate boxes. Use the labeled table for accuracy claims.
2. Show the 10 KB study rows. The gain is 24 more small swimmers across the sample for about 183 extra bytes per frame on average. At 25 KB the receiver still missed 43 of 196 labels. This is a classroom prototype.
3. Turn chunk loss to 100% to show why an incomplete frame is discarded. Restore zero loss and open Mission control for the real WebRTC transfer. Load the models before presenting.

## Reproduce and improve

Run the proposal and control commands in [the web guide](web/README.md#browser-validation) and then `python src/check_results.py runs/browser` from the project root. To check the saved results, run `python src/check_results.py` and `node results/paired_check.mjs`. Inspect [aggregate metrics](results/proposal_val_fast.csv) and [per-photo measurements](results/proposal_val_fast_frames.csv). Tests used Edge 159.0.4402.55 and the local browser ONNX models. The test JPEGs already had a maximum edge of 1280 pixels. The 1920-pixel live limit did not reduce their dimensions.

The follow-up adds separate source videos, negative photos, crowds, synthetic glare and budget selection from 10 to 60 KB. A fully flight-disjoint field evaluation remains open. Keep fixed padding as a control and measure the time and energy the scout consumes on an actual drone. Measure real link throughput, including headers and retries.
