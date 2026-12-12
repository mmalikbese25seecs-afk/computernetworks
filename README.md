# Victim-Recall-Aware Adaptive Video Streaming for Maritime UAV Search and Rescue
EE-353 Computer Networks, BESE-16-B. Muhammad Ali Hassan (541905), Muhammad Salman Ali Malik (552795).

## What it does
A drone sends frames over a weak link to a ground station running YOLOv8. We keep tiles with possible swimmers
in high quality and compress the rest, and compare this with content-blind adaptive bitrate (ABR).

## Requirements
Google Colab (T4 GPU), `ultralytics`, OpenCV, NumPy, pandas, matplotlib, PyYAML. A Kaggle API key (`kaggle.json`).

## Setup
1. `git clone` this repository in Colab and run `pip install ultralytics`.
2. Download the dataset: `kaggle datasets download -d ubiratanfilho/sds-dataset -p data/raw --unzip`
3. Build the subset:
```python
import sys; sys.path.insert(0, 'src')
import data_utils
data_utils.build_yolo_dataset('data/raw', '/content/data/yolo', max_train=2000, max_val=400, max_side=1280, seed=0)
```

## Run
```python
from ultralytics import YOLO
import experiments as ex
ctx = ex.Ctx(YOLO('models/baseline_best.pt'), '/content/data/yolo', 'results')
ex.exp_ceiling(ctx)          # detector on uncompressed frames
ex.exp_traces(ctx)           # 10 bandwidth traces      -> s3_traces.csv
ex.summary_table(ctx)        # mean and 95% CI          -> s3_summary.csv
ex.exp_sweep(ctx)            # fixed budgets            -> s3_budget_sweep.csv
ex.exp_network(ctx)          # delay and packet loss    -> s3_network.csv
ex.exp_scout(ctx, {'yolov8s': ctx.model, 'yolov8n': YOLO('models/scout_yolov8n.pt')})   # -> s3_scout.csv
ex.exp_ablation(ctx)         # tile, margin, confidence -> s3_ablation.csv
ex.figures(ctx)              # fig_s3_*.png
```
Finished rows are skipped on a rerun. Delete a CSV to recompute it.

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

## Main options
Tile 64 px, margin 48 px, scout confidence 0.10, 1200-byte packets, 2 frames/s, 50 ms propagation delay.

## Assumption
The loss simulation treats each packet as independently decodable, which a plain JPEG does not guarantee.
