# SeaLink | Transport and detection experiments

EE-353 Computer Networks · BESE-16-B · Muhammad Ali Hassan (541905) · Muhammad Salman Ali Malik (552795)

**Research question.** When each fragment is necessary to decode an image, which combination of pacing, forward error correction and retransmission protects the most usable images within a deadline? Separately, can receiver processing begin while the sender is still transmitting?

**Main finding.** Under 5% independent loss, the hybrid recovered 634 of 640 frames. Plain UDP delivered 328. The hybrid used 26.90% more estimated IP traffic than the encoded payload. Parity alone returned three more frames by 500 ms than the hybrid. Under queue overflow, pacing eliminated queue drops in the recorded run. Under clean conditions, plain UDP already delivered every frame.

[Hosted experiments](https://sealink-maritime-live.vercel.app/network/) · [Interactive experiments on the local server](http://127.0.0.1:4411/network/) · [Raw UDP trials](results/transport/udp.csv) · [All metrics](results/transport/transport_summary.csv) · [Paired intervals](results/transport/paired_summary.csv)

## 1. Protocol and receiver

The encoder runs on SeaDronesSee images. It produces either a tiled ROI-v3 frame or the whole-frame JPEG baseline under the tiled frame's actual byte limit. Each includes its own reconstruction header. The following experiment sends the actual byte buffers. No image or score is synthesized to replace a missing frame.

```text
  Image encoder         UDP sender       Link emulator       UDP receiver
  ROI / matched JPEG -> fragment  ------> FIFO + loss ------> reassemble
                           |              + jitter                |
                           |                                      +-- verify CRC32
                           +------------- reverse FIFO <----------+-- ACK or NACK
                           |
                           +-- selective repair if requested
```

Three UDP sockets bind to ephemeral 127.0.0.1 ports. The sender, receiver and impairment bridge run in one Python event loop. The bridge deliberately drops datagrams or schedules forwarding with a monotonic clock. The OS carries actual UDP traffic over loopback. Each logical flow has its own independent forward and reverse bottlenecks. Batches of 32 share the CPU, with no shared simulated queue. The deadline clock starts when that trial begins sending and stops at successful receiver reconstruction. Local host overhead and scheduling jitter are included. The separate WebRTC app uses the browser's reliable transport.

Each fragment carries up to 1,100 bytes. Its 12-byte network-order header contains the transfer ID (4 bytes), type (1), fragment or stripe index (1), frame size (2) and CRC32 (4). The receiver handles ordering, duplicates and a short final fragment. CRC32 checks accidental corruption. The harness separately compares each completed payload byte for byte to the source. ACK loss can leave a successful delivery unconfirmed.

| Strategy | Protocol |
|---|---|
| Plain UDP | Send each fragment once. A missing fragment invalidates its frame. |
| XOR parity | Divide fragments into interleaved stripes of at most six. Send one full-length XOR packet per stripe. Zero-pad the final fragment only for the XOR. One missing member can be reconstructed per stripe. |
| Selective repeat | Send an end marker. If the frame is incomplete when the marker arrives, the receiver lists missing indices in a NACK. Send one repair per requested fragment. |
| Hybrid | Send parity before the end marker. Request only remaining gaps. |
| Paced hybrid | Schedule the initial hybrid packets at a fixed 500 Kbps including headers. Repair requests are served immediately. |

All responses traverse the reverse link. The protocol tolerates an incomplete frame as an outcome. A lost end marker, NACK or repair can prevent completion. There is no reliable control channel, second repair round or hidden retry. A flow is counted incomplete once its scheduled packets and responses have drained. This bounded experiment knows when the bridge is empty. A field implementation would also need expiry and sender-side timers. Code is in [udp_lab.py](src/udp_lab.py).

## 2. Link design and outcomes

The controlled input consists of 32 systematically sampled images from the ordered 40 pilot and 23 additional photos. Each has a 10 and 25 KB cap with two encoders. For each of five profiles we test five methods with five repetitions, giving 16,000 attempts. The methods share the same payload and initial loss sequence for a given image and repetition. Additional control packets advance the sequence. Both caps and encoders share a seed within an image. The harness shuffles the trial order. Repeats estimate link variation on the same content.

| Profile | Kbps | One-way delay | FIFO per direction | Packet loss |
|---|---:|---:|---:|---|
| Clear | 4,000 | 10 ms | 48,000 B | None |
| Limited | 500 | 35 ± 5 ms | 48,000 B | None |
| Random | 500 | 35 ± 5 ms | 48,000 B | Independent, 5% |
| Burst | 500 | 35 ± 5 ms | 48,000 B | Stationary 5%, mean three-packet outage |
| Congested | 500 | 35 ± 5 ms | 16,000 B | Tail drop only |

For each admitted datagram the next departure time is max(arrival, previous departure) + 8 × bytes / rate. Exceeding the remaining byte capacity causes tail drop. Random loss occurs after serialization. Propagation adds bounded uniform jitter and maintains FIFO order. In burst mode the bad state exits with probability 1/3 and the good state enters with probability 0.05 / (3 × 0.95). It starts in equilibrium. IP traffic sums the application and control datagrams submitted by both endpoints plus an assumed 28-byte IPv4 and UDP header per datagram. No link-layer cost or packet capture is included.

### Completed frames, percent of 640 attempts per cell

| Profile | Plain | Parity | Selective | Hybrid | Paced hybrid |
|---|---:|---:|---:|---:|---:|
| Clear | 100 | 100 | 100 | 100 | 100 |
| Limited | 100 | 100 | 100 | 100 | 100 |
| Random | 51.25 | 93.28 | 88.44 | **99.06** | **99.06** |
| Burst | 73.44 | 90.00 | 95.94 | **99.22** | **99.22** |
| Congested | 52.34 | 52.34 | 100 | 100 | 100 |

The 5% random-loss hybrid gain was +47.81 percentage points over plain UDP. Its paired photo bootstrap interval was +40.31 to +55.62. Under burst loss the gain was +25.78 points (+20.00 to +31.56). The 5,000 draws resample 32 photos with repeats, encoders and caps kept together. Multiple photos may share a flight. These intervals are conditional on the sampled photos, model and link design.

### Cost, deadlines and counterexamples

- **Random loss.** Parity alone completed 90.94% by 500 ms against 90.47% for hybrid. Hybrid increased eventual delivery and reconstructed 393 fragments by parity, with 75 repair datagrams. Its 95th percentile for successful frames was 530.39 ms. Plain UDP shows 436.36 ms but loses 312 complete frames. Always pair latency with the completion rate.
- **Congestion.** Unpaced hybrid recorded 2,715 queue drops and 80.31% on-time frames. Paced hybrid recorded zero queue drops and 100% on-time frames. Small control packets can still fit after a large data packet is dropped. The selective scheme depends on that end marker.
- **Fast link.** A fixed 500 Kbps pace on the 4 Mbps link increased median latency from 51.61 ms for plain UDP to 223.34 ms. Use pacing appropriate to the bottleneck.
- **Traffic.** In the random profile, selective repeat used 8.93% overhead versus 26.90% for hybrid. Plain UDP used 3.91%. The experiment fixes the image bytes. Protection consumes additional network capacity. Equal-wire-budget optimality has not been established.
- **Application value.** The summary's availableRecall500 sums the saved correct detections whose exact frames arrived by 500 ms and divides by all labels, including failed deliveries. This estimates recoverable information. It excludes inference. It is distinct from actual time to recognition.

## 3. Browser experiment with early receiver inference

[96 WebRTC attempts](results/transport/early.csv) · [Preview results](results/transport/preview_summary.csv) · [Test harness](web/tests/early.mjs)

Eight images, three repetitions, two rates and two scan modes. Warm Edge 159 peers on the same machine send an identical two-layer payload within a 25 KB cap, with 50 ms added delay and no injected loss. Scan order alternates. Each transfer starts timing at send, after encoding. In both modes the receiver can display the preview. The treatment immediately starts a detector on that preview. A provisional message is sent if the scan finishes before final processing starts. The message never completes the transfer. The final reconstruction is scored separately. Each matched pair produced identical final predictions. These tests ran alongside the UDP workload, so timing variation includes CPU contention.

| Pace | Early replies | Replies with ≥1 true match | Median lead in those replies | Final median, off / on |
|---|---:|---:|---:|---:|
| 250 Kbps | 12/24 | 8/24 | 572.5 ms | 1,380 / 1,339.5 ms |
| 2 Mbps | 0/24 | 0/24 | — | 644.5 / 1,032 ms |

At 250 Kbps, early replies contained 44 true and 17 false positives across repeated label instances. Seeing an early candidate is not confirmation. The 572.5 ms figure is conditional on the eight successful early replies. The fast-link slowdown motivated the optional gate in [budget.ts](web/core/budget.ts). It allows speculation when projected detail serialization exceeds the larger of 400 ms and the last measured inference time. It uses the current pace setting, or prior effective rate on an uncapped link. The experiment compares forced-on and off. The gate itself is tested for behavior, without claiming an independently measured accuracy gain.

## 4. Detection and reconstruction quality

[Compressed-frame measurements](results/transport/quality_summary.csv) · [Per-frame boxes and quality](results/transport/detections.jsonl)

The browser encoded 63 labeled frames at two caps and two methods, 252 reconstructions. The research worker retains receiver scores down to 0.01 for the AP curve. Live inference and reported recall use 0.25. Predictions are sorted by confidence, matched one-to-one to the best available same-image swimmer label, and integrated at 101 recall points. AP50–95 averages ten IoU thresholds from 0.50 to 0.95. This is a single-class calculation. It uses the exported detector's suppression and detection limits. PSNR and SSIM compare 8-bit luma against the browser input. SSIM uses non-overlapping 8 × 8 blocks with population moments, including partial edges. Values are averaged by image.

| Sample and cap | Encoder | Recall | AP50 | AP50–95 | PSNR | Block SSIM |
|---|---|---:|---:|---:|---:|---:|
| Pilot 10 KB | ROI | 73.98% | 72.18% | 31.49% | 31.86 dB | 0.7884 |
| Pilot 10 KB | JPEG | 59.69% | 59.11% | 21.61% | 32.83 dB | 0.8107 |
| Extra 25 KB | ROI | 58.82% | 61.70% | 23.79% | 39.45 dB | 0.9236 |
| Extra 25 KB | JPEG | 61.76% | 61.45% | 25.81% | 39.59 dB | 0.9252 |

At 10 KB, ROI protects swimmer detail while giving up whole-image fidelity on the pilot. The additional 10 KB set has 37 versus 8 matches. DJI_0065 alone contributes 34 versus 4. Excluding that source leaves 3 versus 4. All available named validation sources in the local subset already appear in the pilot training selection, pilot evaluation or extra set. New flight-disjoint validation remains open.

## 5. Reproduce and demonstrate

Run the following from the project root using Python 3.12. These checks use the standard library and saved data.

```powershell
py -3.12 src/test_transport.py
py -3.12 src/transport_report.py --input results/transport --check
py -3.12 src/udp_demo.py congested
```

For fresh experiments install the research requirements and prepare the 40 pilot and 23 extra frames following [the data instructions](NETWORK_RESULTS.md). Use the same Node 24 and Edge setup described in the README. The scripts write to runs/transport. Keep copies before repeating a run. Leave the saved results in results/transport intact.

```powershell
cd web
npm ci
npm run corpus
npm run early
cd ..
py -3.12 src/udp_lab.py
py -3.12 src/transport_report.py
```

The optional environment variable DATA_DIR points to the pilot folder. Extra images go in runs/extra/images/val. The verification script expects the default 32 photos, five repeats and all five profiles. Changes in the browser encoder or host timing can change results. Use a separate output CSV for shortened UDP runs.

For a live demonstration, start the local server, open Network experiments, choose Queue overflow and press Run UDP trial. The button runs a new localhost socket experiment with the bundled 22,640-byte sample, using five fixed seeds per method. It requires Python 3.12 on Windows and python3 on other platforms. The trial does not upload input or use swimmer labels. The saved charts stay separate. To regenerate the sample, run `node tests/fixture.mjs` in web after building.

The hosted page uses a Python function to run the same test on server loopback. The function accepts one of five profile names and uses the bundled sample. Five sequential batches each contain one trial per strategy. No network destination, photo or trial size is supplied by the browser. Server scheduling and its clock can change timing. This does not measure the connection between the visitor and the server.

In Mission Control, choose Every photo, ROI-v3, 25 KB and 0.25 Mbps. Enable Preview first and Scan preview on slow links. Compare the provisional message, delivery ACK and final scan. Select 2 Mbps and repeat to see the gate skip an unnecessary scan. The example photo illustrates processing. It cannot establish recall or swimmer safety.
