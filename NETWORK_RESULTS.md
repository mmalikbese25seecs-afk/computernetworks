# SeaLink network evaluation

**What changed when bandwidth fell?** In the 250 Kbps simulation, the automatic budget returned correct detections for 72.83% of swimmer labels within 1.5 seconds. Keeping the original 25 KB budget returned 17.86% in time. A fixed 15 KB budget reached 74.49% on that specific link. Automatic budgeting helps when capacity changes and the right fixed budget is unknown.

There are three different experiments here. The first measures detector outputs on real labeled images. The second times actual local WebRTC transfers with application pacing. The third simulates 43,200 frame attempts from recorded data. All use JPEG photos, including sampled video frames. None constitutes a field trial.

## 1. How much detail survives compression?

![Recall at comparable payloads](results/network/codec_comparison.png)

| Sample and cap | ROI-v3 | Matched JPEG | Progressive JPEG |
|---|---:|---:|---:|
| Original 40 photos, 10 KB | 145/196 | 117/196 | 117/196 |
| Small instances in those photos | 126/167 | 102/167 | 99/167 |
| Original 40 photos, 25 KB | 153/196 | 142/196 | 144/196 |
| Additional 23 photos, 10 KB | 37/68 | 8/68 | 15/68 |
| Additional 23 photos, 25 KB | 40/68 | 42/68 | 41/68 |
| Synthetic glare, 10 KB | 28/56 | 22/56 | 20/56 |
| Crowded pilot photos, 10 KB | 110/148 | 87/148 | 87/148 |

The 10 KB result replicated the [original small-swimmer comparison](PROPOSAL_RESULTS.md). The additional set showed a large gain at 10 KB, but ROI-v3 missed 31 of 68 labels even there. At 25 KB both JPEG baselines found more swimmers in that set. Treat this as evidence for selective compression on tight links, with substantial remaining detection error.

The 678 reconstructions include 40 SeaDronesSee validation photos at four caps, 23 additional validation photos at two caps and 10 glare variants at two caps, each with three encoders. The [four source videos](results/network/videos.csv) were absent from the 136-photo browser pilot. The original model training history may overlap. A video ID cannot prove flight independence. Successive frames can contain the same people. The artificial glare test overlays a central white radial gradient on every fourth sorted pilot image. It retains the labels, including obscured swimmers. The crowded subset contains the 17 pilot frames with at least six swimmer labels. The five pilot photos without swimmer labels yielded zero false positives for all methods at 10 KB. They may contain boats and other objects.

The receiver uses a 0.25 confidence threshold and descending-score one-to-one matching at IoU ≥ 0.50. A small swimmer's longest box edge is at most 3.5% of the longest image edge. All frames are included, even scout misses. ROI-v3 uses a 0.10 scout threshold. Each uniform encoder searches JPEG quality at the largest fitting scale, capped at the actual ROI frame size. ABR-fit counts its JSON header. The Sharp progressive JPEG baseline uses the entire allowance for the JPEG file. Its final reconstruction is scored. This test does not measure time to decode partial JPEG scans. Sharp runs in Node, so its encode and decode times are unsuitable for comparing browser speed.

[Per-frame detections](results/network/codec_frames.csv) · [Pooled results](results/network/codec_summary.csv) · [Crowded and negative cases](results/network/subgroups.csv)

## 2. How soon does the sender receive a result?

![Local timing measurements](results/network/timing.png)

Eight photos, taken every fifth file in sorted order, were paired across seven profiles. That gives 112 timed transfers plus eight preview checks. Each profile starts at 25 KB. ROI-v3 selects the next cap from past feedback. Matched ABR receives the actual payload ceiling without paying for the scout. The first method alternates. When ABR goes first, the harness determines its ceiling outside the timer. Models are loaded and warmed first. The sample is small, timings are hardware-dependent and there is one measurement per photo, method and profile.

The sender snapshots a decoded bitmap, runs the scout for ROI, encodes, transmits and waits for a reply. The receiver acknowledges after reconstruction, then performs detection. Total time ends when the sender receives the result, including zero detections. Deadline recall sums correct matches in results returned by 1.5 seconds and divides by all labels, counting late or missing results as misses. Acknowledgement time includes decode. Do not add decode twice. Effective delivery rate is payload bits divided by send-to-ACK time. It excludes wire headers, control traffic and retries.

Both peers ran inside the same Edge browser. Each transfer incurred 50 ms added delay and a wait based on payload size and the specified rate. Fixed rates were 8, 2, 0.5 and 0.25 Mbps. Collapse and recovery switched between 4 and 0.3 Mbps after the fourth frame. The unstable sequence used 2, 0.25, 4, 0.5, 0.25, 8, 0.3 and 2 Mbps. Changes occur between frames. The channel is reliable and ordered. Timing does not establish behavior on a physical drone link.

**Trade-off.** ROI detected more labels in all seven timed profiles. Matched JPEG returned the result sooner by median time in every profile. ROI had higher deadline recall in five of seven profiles. For example, at 0.5 Mbps it found 37/42 versus 35/42 on time, but median times were 1,167 and 970 ms. During collapse, ROI returned only 76.19% of label matches by the deadline versus 85.71% for ABR-fit.

**Preview test.** At 0.3 Mbps and 25 KB the receiver displayed a separate lower-resolution JPEG first. Four alternating transfers deliberately lost the first main-layer chunk. All four retained a decodable preview. The detector found 14 of the 23 labels across those four previews. No earlier recognition is claimed. Detection runs once, on the best complete layer available at end of frame.

[Raw timings](results/network/live_frames.csv) · [Paired summary](results/network/live_summary.csv)

## 3. Choosing a budget under changing conditions

![Feedback after a link change](results/network/adaptation.png)

The [controller](web/core/budget.ts) starts at 25 KB. It estimates effective Mbps from successful ACKs. A falling sample takes effect immediately. Increases use 55% new and 45% prior rate. The cap targets are 10, 15, 25 and 60 KB, separated at 0.32, 0.68 and 1.7 effective Mbps. They are engineering choices informed by local timing. Two qualifying samples are required to raise the cap. A late result, observed application loss or an eight-frame loss fraction above 2.84% selects 10 KB and adds a recovery delay. A skipped scout frame provides no evidence about delivery. Sensitive thresholds should be retested on different hardware.

We replayed the 40 pilot images in 20 seeded orders for each of nine profiles and six policies. The same random draws apply across methods. The seven paced profiles above use 40 frames instead of eight. Two more run at 0.5 Mbps with independent 10% chunk loss or all-chunk outages lasting three frames on average. The outage transition probabilities are 1/27 into loss and 1/3 out, starting clear. A dropped chunk invalidates its frame. Preview is disabled. The adaptive policy competes with four fixed ROI budgets and an ABR baseline matched to its actual frames.

The model charges 50 ms plus serialization time and 7 ms median decode. It adds the measured upper median time outside the ACK interval for each method, 876 ms for ROI and 674 ms for ABR. It ignores queues and retransmissions. Simulated effective rate divides delivered payload bits by the sum of modeled link times. Repeated orders characterize the same images under different conditions. They do not supply additional independent labels.

| Simulated profile | Auto | Matched ABR | Fixed ROI 25 KB |
|---|---:|---:|---:|
| 250 Kbps | 72.83% | 60.20% | 17.86% |
| Collapse | 74.82% | 66.43% | 64.67% |
| Recovery | 75.23% | 65.64% | 62.88% |
| Unstable | 72.53% | 64.21% | 61.79% |
| Independent chunk loss | 66.20% | 55.10% | 63.57% |
| Bursty outage | 67.81% | 57.88% | 71.20% |

Entries are pooled recall by 1.5 seconds. The simulation favors Auto during collapse more than the timed test does. It averages away processing spikes and leaves more frames for recovery. With complete outages, reducing the frame size cannot rescue an affected frame. Fixed 25 KB retained more detail on the remaining frames.

![Independent loss sensitivity](results/network/loss_curve.png)

For loss probability p, an intact frame has probability (1 − p) raised to its count of 12,000-byte chunks. Multiply that probability by each frame's correct small matches, sum and divide by 167. At 10 KB every frame fits one chunk. At 25 KB, 119 small matches are in two-chunk frames and 11 in three-chunk frames. Equating the expectations gives the 2.84% crossover. This figure depends on these images and on deliberate application omissions, not on physical packet loss in WebRTC.

[Full simulation](results/network/replay_summary.csv) · [Per-seed totals](results/network/replay_runs.csv) · [Example decisions](results/network/budget_trace.csv)

## Reproduce and verify

Use Python 3.12, Node 24, Edge and the dependencies in the main README. The recorded runs used Edge 159.0.4402.72 and Sharp 0.35.6. To regenerate summaries and graphs from saved CSVs, install Matplotlib and run `python src/network_report.py`. To repeat the simulations in place use `$env:STUDY_DIR='../results/network'` in web, run `npm run replay`, then remove that variable. Keep the original CSVs if comparing versions.

For a fresh run use the following PowerShell commands from the repository root. The downloads use the [SeaDronesSee subset](https://www.kaggle.com/datasets/ubiratanfilho/sds-dataset). If the existing pilot data is elsewhere set DATA_DIR to its absolute path and skip demo_data.py. Run one timed experiment at a time.

```powershell
python -m pip install -r requirements-research.txt
python src/demo_data.py
python src/extra_frames.py
cd web
npm ci
npm run study
npm run trials
npm run replay
cd ..
python src/network_report.py runs/network
```

The fresh reports are in `runs/network` and the additional manifest is in `runs/extra/videos.csv`. The saved submission under `results/network` stays intact. The live site uses the saved results at build time. No raw photos are included. These experiments assess a classroom prototype. A negative result cannot establish that an area is clear.
