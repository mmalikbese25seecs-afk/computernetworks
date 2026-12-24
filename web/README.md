# SeaLink Live

A classroom demonstration of maritime image transmission. This is an experiment and cannot establish that someone is safe or in distress.

Create a portable archive after a clean build with `python scripts/offline.py` from web. It writes to `runs/SeaLink-offline.zip` at the repository root.

## Run SeaLink

For the hosted demo open [SeaLink](https://sealink-maritime-live.vercel.app/). To run the full checkout locally, use Node.js 22+, npm, Edge and Python 3.12. From this directory run `npm ci`, `npm run build`, then `node tests/serve.mjs --start`. Visit http://127.0.0.1:4411. On Windows without the py launcher, set `$env:SEALINK_PYTHON = (Get-Command python.exe).Source` before starting the server or tests. The demo reads the included models and sample. The first comparison loads about 41 MB of models and WebAssembly. Allow a few minutes on slow links. If browser storage is available, the Lab and Mission control reuse the public detector files for up to 24 hours. Photos are never written to that cache. Clear site data to force a fresh download after replacing a model. Labeled datasets are only needed to rerun the research benchmarks.

1. **Photo lab**. Choose **Try the sample** and **Run comparison**. ROI-v3 prioritizes likely swimmer regions. ABR uses uniform JPEG quality. The constrained preset starts at 0.5 Mbps, 250 ms delay and zero loss. Compare the two reconstructed photos, encoded bytes and independent receiver detections. Use **Show priority tiles** to see the selected squares. Select an image to enlarge it.
2. **Mission control**. Choose **Open Mission control** after a successful run. **Send sample** loads the bundled photo again. Personal uploads stay in the Lab unless you separately choose a file in Mission control. Keep **Both stations** for two peers in one tab. Open **Transmission log** for detailed timings. For a second device, start with **Receiver** and follow the pairing steps below.
3. **Network**. Choose **Test packet loss** after delivery. Select a link and choose **Run UDP trial**. The live table reports five sends per strategy. The separate saved study reports 640 attempts per strategy per profile. Select a bar to inspect the metrics. Expand **Explore preview timing and image quality** for the other studies.

### Troubleshooting and controls

- **Edit settings** returns to the budget. **Advanced settings** contains single-method runs, bandwidth, delay, chunk loss, byte matching and Deep scan. **Reset defaults** restores the comparison settings. **Use sample** restores the built-in photo.
- If a frame drops, choose **Clear** and rerun. Set loss to 100% to check that the receiver skips incomplete frames. To measure recall, expand the labeled study under the results.
- If models fail to load, check connectivity and retry. If direct pairing fails, try **Both stations**. On localhost use the Node test server for pairing and UDP. Opening an HTML file directly cannot serve the worker or API routes.
- After a build, run `node tests/journey.mjs` for just the phone walkthrough or `npm test` for the full suite. To test the hosted site, set `SITE` to the deployed origin without a trailing slash, and clear that variable before switching back to localhost.

### Implementation guide

The static Lab and Mission control call the same browser pipeline. Edit `core/codec.ts` and `core/detect.ts` in source. The build regenerates the copies in `public/engine/`. The static page loads `bay.js` before `lab.js` to initialize routing and DOM helpers. Mission control passes frames through `core/mission.ts` and a WebRTC channel in `core/link.ts`. The UDP page separately posts only a profile name to the loopback experiment. It never forwards a visitor's photo.

ROI-v3 applies the proposal score with equal weights for uncertainty and relative size. The score controls padding around each full box. The macroblock size is 64 pixels and the background and tile JPEGs use separate quality ladders. The default Lab comparison fits ABR into the actual payload used by ROI-v3, searching JPEG quality at the largest usable scale. Disable matching to compare the original ABR ladder at the same ceiling. In the Lab, a missing 12 KB chunk invalidates the whole frame. The Lab simulates link timing and shares loss draws across methods. Mission control uses WebRTC and simulates losses independently.

The site uses public/index.html for the static experience and /mission/ for Next.js. In Next development, open /index.html. The six scene files and full movie under public/films/ were re-encoded from the supplied MP4s using H.264 CRF 24, a 3500 kbps cap and copied audio. The Git repository includes both ONNX models and all seven films. The smaller in-app source.zip leaves those out. When using that archive, copy public/models/ and public/films/ from the repository. Run node tests/lab.mjs after building to check the new UI.

## Network experiments

After building, run `node tests/serve.mjs --start` and open http://127.0.0.1:4411/network/ on this PC. The local UDP trial uses Python 3.12 (the Windows py launcher or python3) and an encoded sample. On the [hosted dashboard](https://sealink-maritime-live.vercel.app/network/), the fixed-size live experiment runs on server loopback. Only the selected profile goes to the function. The saved report uses aggregate CSVs. See [the transport report](../TRANSPORT.md) for the measured trials, methodology and reproduction steps.

The latest link panel records the selected ICE path and RTT when the browser exposes them. These describe the peer connection. The configured delay and loss are added above that connection. The CSV uses decimal KB for budget, bytes for limit and payload, milliseconds for times, Mbps for rate, and percentages for loss. The sent and received counters are cumulative for the candidate pair. A blank counter is unavailable. App bytes count submitted forward payload and control messages. Error rows with no receipt retain zero placeholders for missing sizes and durations. Held frames are excluded from the attempt denominator. Successful replies include zero detections. The p95 is the nearest-rank 95th percentile of completed replies in the latest 40 records.

Enable Preview first and Scan preview on slow links to request a provisional scan. A short or unknown delivery window skips speculation. Only the final result completes the transfer. If detail is lost, the receiver may reuse the scan of that preview. A preview scan cannot rule out a swimmer. Standalone ABR in Every photo mode skips scouting.

## Feedback and progressive delivery

Open Mission control and choose Every photo for repeatable comparisons. Leave the manual budget selected to reproduce previous single-method transfers. Compare now uses matched ABR. The sender encodes the same photo twice, and the full ABR message must fit the actual ROI payload including any preview.

- **Auto budget** starts at 25 KB. It uses recent acknowledgement rates, simulated chunk drops and a 1.5 second response target. The log shows the next cap. During Compare only the ROI result updates the policy. Choose a preset to return to manual control. Use the bandwidth selector to vary the cap on the simulated link while keeping Auto enabled.
- **Preview first** sends a separate JPEG of up to 22% of the cap or 4 KB, whichever is lower. It applies to tiled ROI frames from 10 KB. The main layer gets the remaining allowance. A complete main layer replaces the preview. If detail is incomplete, an intact preview goes to the detector. If neither layer is complete, the frame drops. The ground station shows the decoded layer and its own budget. The sender counts both layers.
- **Live link** shows the most recent 40 attempts and can save their timings to CSV. Blue is the send-to-ACK duration including decode. The full bar ends on the result or drop reply. The time starts at image loading or frame capture for a fresh photo or video sample. Manual resends may reuse the scout. In Compare the second clock starts at ABR encoding. Changing Auto or reconnecting resets the chart. The count of results by 1.5 seconds includes replies with zero detections. Measuring recall requires labels.
- **Research** includes [timed trials, link simulations and detector comparisons](../NETWORK_RESULTS.md). Use the saved CSVs for numbers. The live graph and uploads have no ground truth. A public site can still serve its downloadable source archive and models even with a private Git repository.

## Mission control walkthrough

1. The sender reads a photo locally and limits its longest edge to 1920 pixels. The scout sees a square, padded 640 × 640 copy. Its swimmer threshold is 10%. This deliberately favors finding more candidates.
2. Without a swimmer, the default rule holds the photo. **Send photo** overrides the rule and reuses the current detections. Choose **Every photo** to stream without gating.
3. ABR tries progressively smaller JPEGs of the whole image. ROI-v3 builds a lower-quality background, packs selected 64 × 64 tiles into a higher-quality JPEG, and sends the tile positions. Both count the actual header and image bytes against the same limit. If no tiles fit, ROI-v3 uses the whole-frame ladder. ROI-v2 remains available as a control.
4. A reliable, ordered WebRTC data channel sends the frame as 12,000-byte chunks. Both stations mode connects two peers in one browser. For two devices, open Receiver on the laptop and scan its QR code with the phone, or enter the code on Sender. Only share this code with the intended sender. Vercel caches the WebRTC offer and answer for three minutes. A Google STUN server helps establish direct connectivity. No paid relay is configured. If campus Wi-Fi blocks peers, try a personal hotspot or Both stations.
5. The receiver decodes the background, puts detail tiles back in their positions, acknowledges delivery and runs a separate YOLOv8s detector at 25%. No scout predictions travel with the image. The log reports the elapsed time until that acknowledgement, including any simulated wait and decoding. Receiver inference excludes the initial model download. A model wait of 100 ms or more appears separately in the receiver log.
6. Select **Compare** and press **Send photo**. Compare caps ABR at the actual size of the ROI transfer. Each attempt is independent. Results count detections. Without labeled photos, confidence and detection count cannot establish recall.

## How to demonstrate ROI-v3

ROI means region of interest. Adaptive bitrate (ABR) is the whole-frame baseline. Both methods use the same receiver model and the same per-frame budget. Changing a control affects the next send. Choose Compare, keep the default 25 KB budget and press Send photo. Use the grid icon to reveal the ROI-v3 tile locations. The mint bar shows the background JPEG and the gold segment includes the detail JPEG and header. The photograph itself is never sent to Vercel.

The sender compares each encoded frame with the selected photo's actual file size. This includes resizing to a maximum edge of 1920 pixels. A small source can grow, which the sender reports explicitly. Compare generates two payloads, so sending both costs their sum. Video has no single input file per sampled frame and shows payload sizes only. A dropped frame still has an encoded size.

The live ROI encoder blanks selected tiles in the background JPEG before packing the detail JPEG. When bandwidth is tight the encoder reduces margins, then tries progressively smaller background images down to one eighth of each dimension. It keeps the selected tiles at native resolution. If no combination fits, the encoder falls back to whole-frame JPEG. The Stage 3 research implementation remains in src/roi_v2.py.

Fast mode runs one prediction per detector. Deep scan adds a second view with the long edge reduced to 288 pixels inside the same 640-pixel canvas. It can recover differently sized swimmers and can add false alarms. Each pass suppresses duplicates above 0.5 IoU. Across passes, detections compete in descending confidence order above 0.25 IoU. The receiver always scans its own reconstruction.

## Browser validation

Run from web/ with dependencies installed, the public model files present and labeled JPEGs under ../data/images/val with matching YOLO files in ../data/labels/val. The test uses local Edge by default. It accepts CHANNEL=chrome if Chrome is installed. In PowerShell run the following.

```powershell
node scripts/prepare.mjs
node tests/codec.mjs
$env:PROPOSAL = '1'
$env:BUDGETS = '10,15,25'
node tests/benchmark.mjs
Remove-Item Env:PROPOSAL, Env:BUDGETS
$env:CONTROL = '1'
node tests/benchmark.mjs
Remove-Item Env:CONTROL
node tests/benchmark.mjs
$env:DEEP = '1'
$env:BUDGETS = '25'
node tests/benchmark.mjs
Remove-Item Env:DEEP, Env:BUDGETS
```

The default run checks 10, 25 and 60 KB, with 1 KB equal to 1000 bytes. Use SPLIT=dev to evaluate the 16 development images separately. Each run replaces the summary and per-image CSV for that split and scan mode under ../runs/browser. CONTROL compares ROI-v3 with fixed padding and uniform JPEG using the full budget. The before files preserve the previous encoder measurements. The Research panel reads the submitted CSVs from ../results at build time.

The benchmark runs the actual browser worker, encoder and decoder without WebRTC or packet loss. It evaluates every file to isolate codec behavior. It matches class-zero boxes to unused labels in descending confidence order at IoU ≥ 0.50. Recall is TP / (TP + FN) and precision is TP / (TP + FP), pooled across photos. Saved percentage compares total payload bytes to total input JPEG bytes. Scout and Clean use the input files as references. Gated recall counts all labeled swimmers in scout-held frames as misses. The selected JPEGs were already resized to at most 1280 pixels by demo_data.py. Results describe this subset, which informed development, and require independent verification on new flights.

After building, run node tests/smoke.mjs and node tests/pair.mjs to exercise WebRTC. The tests accept a local PHOTO path. Setting SITE to the deployed origin checks a hosted build. Neither test uploads photos to the signaling service.

## Training pilot

The [SeaDronesSee subset](https://www.kaggle.com/datasets/ubiratanfilho/sds-dataset) was sampled using the supplied train and validation splits. From the training split, 80 photos went to fitting and 16 to checkpoint selection. The 40 validation images contained 196 labeled swimmers. They were held out from this fine-tuning run and may have appeared in earlier research evaluations. This small selection includes multiple frames from the same dataset and is not an independent field trial.

From the project root in Windows, use Python 3.12 with torch, torchvision, ultralytics, numpy, opencv-python and PyYAML. Use the original trusted checkpoints. Run the following in order.

```powershell
python src/demo_data.py
python src/demo_tune.py
python src/demo_eval.py
python src/demo_calibrate.py
python src/demo_report.py
```

This freezes the first 22 modules, trains each detection head for four CPU epochs, and recompresses half the fitting photos. Checkpoints are saved under runs/demo. The report in results/demo_validation.csv compares raw and quality-30 JPEG inputs. Read the rows with NMS overlap 0.5 and confidence 0.10 for the scout and 0.25 for the receiver for the chosen one-pass settings. The 0.7 overlap rows are the previous configuration. Separate rows test thresholds selected on the 16 development images. These are Python evaluations, so image resampling can differ from the browser. Deep scan is evaluated separately on user inputs.

The original detector weights are retained. The fine-tuned receiver missed more swimmers in both conditions, and the new scout added more false positives than its increase in correct detections justified. For a larger experiment, collect labeled close overhead shots, swimmers in groups, glare and empty water, and separate training and evaluation by flight.

## What to read

- `core/codec.ts` contains the JPEG ladder, tile selection, packing and reconstruction.
- `core/mission.ts` contains chunk transmission, loss simulation, reassembly and acknowledgements.
- `core/link.ts` connects WebRTC peers. `public/detect.js` runs ONNX inference in a worker.
- `app/Station.tsx` handles file input, playback and orchestration. The original Streamlit research project remains separate.

The delay and rate controls add a simulated wait of latency plus frame bits divided by link rate. Chunk loss intentionally omits application chunks. The receiver discards an incomplete layer and can retain a complete preview. Counts exclude control messages, network headers and any WebRTC retransmissions. Video samples the latest frame only after the previous result. A stopped sample can finish in flight. Camera uses the device's native photo picker. Large photos, busy devices and first-time model downloads can add delay. Use recent Chrome or Edge and wait for models to load before presenting.

The historical Python experiments used 960-pixel inference, a different quality ladder, tile bitmask, and packet assumptions. Browser results use a shorter ladder, JSON tile indices and 640-pixel inference for responsiveness. They will differ from saved measurements.

## Run and reproduce

Use Node 22+ and run from web/. A fresh Git clone is ready for npm ci. The following export options are only needed to regenerate public/models/. These browser models are derived from scout_yolov8n.pt and baseline_best.pt trained on SeaDronesSee.

- Standard export with the original trusted checkpoints uses Python 3.12, torch, torchvision, ultralytics, onnx and onnxruntime. Run `python scripts/export.py`.
- Lightweight offline conversion for these exact checkpoints uses numpy and `npm install --no-save onnx-proto`, then `python scripts/convert.py`. This reads the trained tensors, folds batch normalization into convolutions, and serializes the fixed YOLOv8 graph.
- Run `npm ci`, then `npm run dev`. For production use `npm run build`, then `node scripts/stage.mjs` to create the Vercel deployment in ../.release/sealink-maritime-live. This includes the HTTPS pairing function and the Python UDP demo with a fixed sample and loopback endpoints. For local pairing, run `node tests/serve.mjs --start` after building and open http://127.0.0.1:4411. The Next development server supports only Both stations. The optimized model downloads total about 29 MB for both stations, plus about 12 MB of WebAssembly.
- Run `node tests/smoke.mjs` after building on Windows with Edge. The smoke test uses public/art/sample.webp or a local image specified with PHOTO. The sample is only a software check. Use original unannotated images for evaluation.

## License

SeaLink Live is available under AGPL-3.0-only. See LICENSE and /source.zip. Ultralytics YOLO is distributed under AGPL-3.0. The model files are downloadable by design. Input files stay in the browser until encoded image data is sent to the paired receiver. No image database is used. Research plots and dataset material remain subject to their original terms.
