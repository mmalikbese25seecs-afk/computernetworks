# How one photo gets to the receiver

**EE-353 · BESE-16-B**

Muhammad Ali Hassan (541905) · Muhammad Salman Ali Malik (552795)

For a fresh clone, follow the setup in the [README](README.md) and open the sample. Keep the original and both reconstructed pictures on screen. The easiest place to start reading is [lab.js](web/public/lab.js).

## 1. Which pixels get more bytes?

1. [index.html](web/public/index.html) contains the page. [bay.js](web/public/bay.js) switches between sections. [lab.js](web/public/lab.js) handles input, settings, progress and results. The Lab gives both methods the same simulated loss pattern.
2. [detect.ts](web/core/detect.ts) talks to a worker in [detect.js](web/public/detect.js). The scout looks for possible swimmers. A low threshold of 0.10 lets weak candidates through. Some are false alarms. The receiver later uses its own model at 0.25 on the reconstructed photo.
3. In [codec.ts](web/core/codec.ts), `regions` picks the 64 × 64 squares touching each candidate and its margin. A set keeps an overlapping square only once. `copyTiles` packs these squares together for a separate JPEG.
4. `encode` tries combinations of background size and JPEG quality. The header, tile locations and both JPEGs all count. If no tiled version fits, the encoder tries a whole-picture JPEG. `decode` uses the saved positions to put the tiles back.
5. `uniformFit` gives the whole-picture method the number of bytes ROI-v3 actually used. For example, if the cap is 25,000 and the ROI picture uses 22,640 bytes, the matched JPEG gets at most 22,640. Sending both pictures costs the sum of their sizes.

**Try the margin calculation.** Suppose a box has confidence 0.60 and half the area of the biggest box. Its priority is `0.5 × (1 − 0.60) + 0.5 × (1 − 0.50) = 0.45`. With 40 pixels available, that gives 18 pixels around the box. The box itself stays covered. Two margins can still end up selecting the same grid squares.

## 2. What happens on the link?

| Where to look | What runs | Unit and timing rule |
| --- | --- | --- |
| [Station.tsx](web/app/Station.tsx), [link.ts](web/core/link.ts), [mission.ts](web/core/mission.ts) | Two WebRTC peers. The app can delay or skip chunks. Decode comes before the acknowledgement. The final detection reply is separate. | 12,000-byte chunks and a 1,500 ms response target. A complete preview may survive missing detail. |
| [udp_lab.py](src/udp_lab.py), [udp_demo.py](src/udp_demo.py) | Local UDP sockets with a queue between the sender and receiver. The return path has its own queue. | Up to 1,100 data bytes per fragment. The study reports both verified arrivals and the subset received within 500 ms. |
| [netsim.py](src/netsim.py) | The earlier Python simulation estimates when data gets through. It assumes part of a damaged picture can be used. | 1,200-byte payloads, 40-byte headers, 2 frames/s, 50 ms propagation and a 650 ms deadline. |

In [budget.ts](web/core/budget.ts), `controller` uses recent replies and losses to choose the next cap. A missed deadline can lower it right away. Raising it takes good replies. `canScanEarly` checks if the preview has enough time to be useful.

**Trace a dropped UDP packet.** In [udp_lab.py](src/udp_lab.py), `Trial.start` splits the file. `Link.schedule` queues or drops a packet. `Assembly.put` checks incoming pieces. Parity can rebuild one missing piece in a group. With selective repair, the receiver can ask for missing pieces after the end marker. Hybrid uses both. Paced hybrid also spaces out the first sends. The receiver checks size and CRC32. Losing the acknowledgement can leave the sender unsure even when the picture arrived.

The [network page](web/app/network/page.tsx) sends a profile name to [the local server](web/tests/serve.mjs). It uses a fixed sample. The local Python command and [hosted function](web/api/udp-demo.py) are separate entry points. [signal.js](web/api/signal.js) handles pairing.

## 3. How is a swimmer counted?

Open [benchmark.mjs](web/tests/benchmark.mjs) next to [score.mjs](web/tests/score.mjs). The detector sees the photo. The scoring code reads the labels afterwards. It checks high-confidence guesses first. A guess needs at least 50% overlap measured as the shared area divided by the combined area (IoU). Each label can match once.

- **TP** is a match. **FN** is a label left over. **FP** is a guess left over, including a duplicate.
- **Recall** is `TP / (TP + FN)`. **Precision** is `TP / (TP + FP)`. The browser study adds up the counts before dividing.
- **Small** means the longer side of the label box is at most 3.5% of the photo's longer side. In the [10 KB ROI-v3 row](results/proposal_val_fast.csv), `smallTP / small` is `126 / 167 = 75.45%`. All sizes together give `145 / (145 + 51) = 73.98%`. The same swimmer can appear in more than one photo.

[check_results.py](src/check_results.py) recalculates totals from individual rows. [paired_check.mjs](results/paired_check.mjs) samples whole photos with replacement to see how the paired difference changes. The sample photo in the app has no labels.

## 4. How to read the results

The [network study](NETWORK_RESULTS.md) uses different samples for each question. Count a labeled swimmer each time it appears in a frame. A correct match in two photos can describe the same person.

- **Detail.** At 10 KB the [pilot](results/network/codec_summary.csv) has 126 small matches for ROI-v3 and 102 for matched JPEG out of 167 labels. The [fixed-margin control](results/margin_val_fast.csv) has 127. These results support selecting tiles but do not establish an advantage for the adaptive margin.
- **Time.** The [timed trials](results/network/live_frames.csv) use eight photos across seven link profiles. For each method, exclude the separate preview experiment. Sum the correct matches on replies within 1,500 ms and divide by the number of labels across all attempts. Late replies contribute zero matches. ROI-v3 returned 232 of 294 on time and matched JPEG returned 236.
- **Delivery.** The [UDP study](TRANSPORT.md) uses a different clock. At 5% random loss the hybrid method delivered 634 of 640 frames intact. This counts complete files, including late arrivals. Check the separate 500 ms measure before drawing conclusions about speed.

## 5. Where to change or repeat a test

| Task | Source and output |
| --- | --- |
| Check saved results | From the repository root run `python src/check_results.py` and `node results/paired_check.mjs`. Compare the 10 KB rows in [the compression study](PROPOSAL_RESULTS.md). |
| Repeat the live and simulated network studies | [study.mjs](web/tests/study.mjs) measures encoding. [trials.mjs](web/tests/trials.mjs) times WebRTC. [replay.mjs](web/tests/replay.mjs) applies seeded link changes to the recorded rows. [network_report.py](src/network_report.py) writes tables and figures. |
| Repeat transport tests | [corpus.mjs](web/tests/corpus.mjs) saves payloads and predictions. [early.mjs](web/tests/early.mjs) times preview scanning. [transport_report.py](src/transport_report.py) joins the measurements and checks each trial. |
| Run the Python experiments | [run.py](src/run.py) chooses a step. [data_utils.py](src/data_utils.py) prepares splits. [experiments.py](src/experiments.py) keeps frame order and budgets consistent. [metrics.py](src/metrics.py) scores predictions. |
| Compare older methods | [streaming.py](src/streaming.py) covers fixed JPEG and ABR. [roi_streaming.py](src/roi_streaming.py) is the first tile method. [roi_v2.py](src/roi_v2.py) checks the byte limit. Browser ROI-v3 lives in `web/core/codec.ts`. |
| Prepare or train models | [train_baseline.py](src/train_baseline.py) handles the larger training run. The `src/demo_*.py` scripts cover the small pilot and [extra_frames.py](src/extra_frames.py) selects other videos. See the [pilot commands](web/README.md#training-pilot). |
| Check a browser export | `web/scripts/export.py` exports trusted checkpoints. `convert.py` and `weights.py` offer a separate conversion route. With the research packages and onnxruntime installed, run `python scripts/verify.py` from `web/` to compare both models. |
| Find a test | [test_data.py](src/test_data.py) checks split handling. [test_transport.py](src/test_transport.py) checks the protocol. The browser suite in [package.json](web/package.json) ends with [journey.mjs](web/tests/journey.mjs). |
| Inspect the results viewer | [app.py](app.py) runs the Streamlit dashboard. [prepare.mjs](web/scripts/prepare.mjs) copies saved research assets and compiles the shared browser code when building the web app. |

Edit the source files and rebuild. The files in `web/out/` are generated. Keep the saved CSVs for comparison and use a new output folder for changed experiments.
