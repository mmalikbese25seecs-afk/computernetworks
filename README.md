# Victim-Recall-Aware Adaptive Video Streaming for Maritime UAV Search and Rescue
EE-353 Computer Networks, BESE-16-B. Muhammad Ali Hassan (541905), Muhammad Salman Ali Malik (552795).

## What it does
A drone sends frames over a weak link to a ground station running YOLOv8. We keep tiles with possible swimmers
in high quality and compress the rest, and compare this with content-blind adaptive bitrate (ABR).


A swimmer may occupy just a few pixels. If we blur everything equally, those pixels can disappear.
SeaLink runs a small detector on the sender to pick areas worth keeping. It sends one picture of the
background, a second JPEG containing the selected squares and a list of where they go. All three
share one byte limit. The receiver puts the picture back together and looks for swimmers on its own.

[Follow one photo through the code](CODE_GUIDE.md) to see how SeaLink selects tiles, counts bytes, repairs missing packets and scores a detection.

## First visit

Open [SeaLink](https://sealink-maritime-live.vercel.app/) in a recent desktop Edge or Chrome browser. The three experiments share a sample photo. No account, camera, dataset or second device is required. **Pipeline** is an illustrated walkthrough. For measurements, start with **Try the sample**.

| Step | What to do | What to look for |
| --- | --- | --- |
| 01 · Photo lab | Choose **Run comparison** with the 25 KB default. | The drone, ROI-v3 and ABR panels show the same scene. The ABR payload must be at most the ROI-v3 payload, which must be at most 25,000 bytes. **Show priority tiles** highlights the regions given extra detail. |
| 02 · Mission control | Select **Open Mission control**, keep **Both stations**, then **Send sample**. | A local WebRTC connection delivers the reconstructed image to the ground station. Open **Transmission log** for the acknowledgement and receiver output. |
| 03 · Network | Choose **Test packet loss**, select **Queue overflow**, then **Run UDP trial**. | Each of five methods sends the fixed frame five times. Compare verified frames, arrivals within 500 ms and total traffic. Repeat with **Clear**. The saved study stays unchanged. |

The model files and runtime download on the first scan. Browser encoding, inference and timings can vary by device. A detection count on the illustration cannot establish accuracy. Use the [labeled comparison](PROPOSAL_RESULTS.md) for recall, and the [user manual](web/README.md) for uploads, pairing, advanced settings and troubleshooting.

## Networking experiments

[Transport report and reproduction steps](TRANSPORT.md) · [Measured trials](results/transport) · [Network experiments](http://127.0.0.1:4411/network/)

This local build adds a UDP experiment with a finite bidirectional queue, independent and burst loss, parity, selective repeat and pacing. The saved study covers 16,000 transfers. The separate WebRTC station now tracks ICE round-trip time and the actual comparison ceiling. It can scan previews on slow links. [Open the network experiments online](https://sealink-maritime-live.vercel.app/network/). The live UDP trial runs on server loopback there. It measures the configured test link on the server, separate from your internet connection.

For the offline package, extract the ZIP and double-click **Start SeaLink.cmd** on Windows with Node 22+ and Python 3.12 installed. From a source checkout, build the web app using the commands below first. Launching the local server needs no Kaggle account or model downloads. Use **Both stations** for a local presentation.


## Adaptive delivery and new results

[Network evaluation, figures and commands](NETWORK_RESULTS.md) · [Raw measurements](results/network)

In Mission Control choose **Every photo**, enable **Auto budget** and send a few frames. Adjust bandwidth in **Simulate network conditions** to see how the next frame responds. **Preview first** adds an independently decodable fallback to eligible ROI transfers. Both switches start off. The live chart distinguishes acknowledgement from detection and exports the most recent 40 attempts as CSV. Compare gives the whole-frame JPEG the actual ROI payload as its ceiling.

At 10 KB the original 40-photo result replicated, with 126 of 167 small swimmer instances detected versus 102 for matched JPEG and 99 for progressive JPEG. On 23 additional photos, ROI found 37/68 versus 8/68 and 15/68. At 25 KB, matched JPEG led 42 to 40 on those additional photos. Local timed WebRTC trials showed a processing cost for the scout. See the report for the seven paced profiles and separate replay simulations.

![Measured WebRTC results](results/network/timing.png)

## Reading the results

The sample picture illustrates the steps. To check accuracy we need pictures with known swimmer locations.
In the 40-photo browser test at a 10 KB limit we found **126 of 167 small swimmer instances**.
Whole-frame JPEG found 102 at a similar payload and 99 with access to the full allowance.
At the 25 KB limit the payload averaged **20.20 KB** against 246.85 KB input, a **91.82% reduction**.
The receiver still missed 43 of 196 labels. Read [the comparisons and limitations](PROPOSAL_RESULTS.md).
This is a classroom prototype. A missed detection cannot rule out a person in the water.

## Requirements and setup

Run commands from the project root. Use Python 3.12 and Node.js 22 or newer.
Install Edge for the browser tests. On Windows the local UDP demo looks for `py -3.12`. If Python is installed without the launcher, set `$env:SEALINK_PYTHON = (Get-Command python.exe).Source` in PowerShell first. On other platforms the server defaults to `python3`.
The saved-results check uses only the Python standard library. The website includes the browser models,
sample image and films. No training, Kaggle login or notebook is needed for the demo.

```powershell
python src/check_results.py
python src/test_transport.py
python src/transport_report.py --input results/transport --check
node results/paired_check.mjs
cd web
npm ci
npm run build
npm run check
npm test
node tests/serve.mjs --start
```

The checks should print passing frame and transport summaries. The build writes `web/out/`. The test suite ends with `PASS phone journey` and writes screenshots under `web/.playwright/`. Open http://127.0.0.1:4411 and follow **First visit**. Stop the server with Ctrl+C.
For the separate Python results dashboard, run the following from the project root.

```powershell
python -m pip install -r requirements.txt
python -m streamlit run app.py
```

## Reproduce the browser measurements

Use a clean Python environment. The download script uses curl and the official splits of the
[SeaDronesSee subset](https://www.kaggle.com/datasets/ubiratanfilho/sds-dataset).
It fetches 96 training and 40 validation images. Rerun if any downloads failed.
The commands below assume npm ci has already finished.

```powershell
python -m pip install -r requirements-research.txt
python src/demo_data.py
cd web
$env:PROPOSAL = '1'
npm run benchmark
Remove-Item Env:PROPOSAL
$env:CONTROL = '1'
npm run benchmark
Remove-Item Env:CONTROL
cd ..
python src/check_results.py runs/browser
```

Expect summary and per-photo CSVs in `runs/browser/`. The check compares the two runs and
checks the saved ten-trace summary. JPEG sizes and predictions can vary across browser versions.
The validation set informed development. A new set of flights is needed to test generalisation.

## Reproduce the Python experiments

For the larger experiment, install the research requirements above and set up Kaggle CLI access.
Keep keys outside Git. The detector checkpoints used for evaluation are in `models/`.

```powershell
python -m pip install kaggle
python src/test_data.py
kaggle datasets download -d ubiratanfilho/sds-dataset -p data/raw --unzip
python src/run.py prepare
python src/run.py all
```

`prepare` builds up to 2,000 training and 400 validation images at a maximum side of 1280 pixels.
`all` evaluates up to 150 validation frames containing swimmers. It writes fixed-quality and
milestone tables, ten traces, budget sweeps, network and detector comparisons, ablations and
figures to `runs/research/`. Finished trace rows can be reused. Choose a fresh `--out` folder
when changing the data, weights or settings. Use `python src/run.py all --frames 1 --out runs/test`
for a short pipeline check. One frame is insufficient for accuracy claims.

Use `python src/run.py --help` for individual experiments. Optional `train` and `train-scout`
start from the pretrained YOLOv8s and YOLOv8n weights. A GPU is recommended for training.
Pass the new checkpoints to evaluation using `--model` and `--scout`.
See [the training pilot](web/README.md#training-pilot) for the separate small CPU experiment.

## Files
| File | Purpose |
|---|---|
| `src/data_utils.py` | SeaDronesSee to YOLO format |
| `src/metrics.py` | detection, matching, recall and precision |
| `src/streaming.py` | fixed JPEG and ABR baselines |
| `src/roi_streaming.py` | Stage 2 ROI method |
| `src/roi_v2.py` | ROI method that respects the byte budget |
| `src/netsim.py` | packets, delay, loss, duplication |
| `src/experiments.py` | all Stage 3 experiments and figures |
| `src/train_baseline.py` | detector training |
| `src/run.py` | prepare, train and run experiments from the terminal |
| `web/public/index.html`, `bay.js`, `lab.js` | home, pipeline and simulated comparison |
| `web/app/Station.tsx`, `web/core/link.ts` | file and sample inputs, peer setup and transfer lifecycle |
| `web/app/network/page.tsx`, `web/api/udp-demo.py` | live trial and read-only study summaries |
| `src/udp_lab.py`, `src/udp_demo.py` | UDP protocol, emulated link and bounded sample batch |
| `web/tests/journey.mjs` | first visit across all three experiments at phone width |
| `web/core/codec.ts` | browser compression and reconstruction |
| `web/public/detect.js` | scout and receiver in a browser worker |
| `web/core/mission.ts` | send chunks and acknowledge frames |
| `web/tests/benchmark.mjs` | score reconstructions against labels |
| `results/` | submitted measurements and figures |
| `web/core/budget.ts` | Feedback from recent deliveries and deadlines |
| `web/tests/study.mjs` and `trials.mjs` | Matched codec and timed WebRTC studies |
| `web/tests/replay.mjs` | Deterministic changes in bandwidth and loss |
| `src/network_report.py` | Check measurements and regenerate tables and graphs |
| `src/check_results.py` | verify tables from individual rows |

## Network assumptions

The Python experiment uses 1200-byte packets, 2 frames/s and a 50 ms propagation delay.
It treats packets as independently decodable, which a plain JPEG does not guarantee.
The browser uses 12,000-byte application chunks. Incomplete layers are discarded. An intact preview can survive a missing detail chunk. Its simulated delay
and loss are separate from WebRTC transport. Payload sizes exclude network headers and retries.
Both studies use JPEG frames. They do not measure continuous video codec performance.

Generated files, notebooks, raw data and local runs stay outside Git. See [web/LICENSE](web/LICENSE)
for the website license. Dataset, weights and media retain their respective terms.
