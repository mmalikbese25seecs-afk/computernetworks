"""Tabulate the held-out evaluations with both overlap settings."""
from pathlib import Path
import csv, json

root=Path(__file__).resolve().parents[1]
with (root/'runs/demo/demo_validation.csv').open('w',newline='') as f:
    writer=csv.writer(f)
    writer.writerow(['role','weights','input','images','NMS_IoU','confidence','TP','FN','FP','recall','precision','F1'])
    for role in ('scout','receiver'):
        for name in ('original','tuned'):
            runs=root/'runs/demo'
            default=.10 if role=='scout' else .25
            fixed=json.loads((runs/f'{role}-{name}.json').read_text())
            sweep=json.loads((runs/f'calibration-{role}-{name}.json').read_text())
            for iou,threshold,data in [(.7,default,fixed['results']),(.5,default,sweep['default']),(.5,sweep['threshold'],sweep['calibrated'])]:
                for variant,m in data.items():
                    writer.writerow([role,name,variant,fixed['validation_frames'],iou,threshold,m['tp'],m['fn'],m['fp'],m['victim_recall'],m['victim_precision'],m['f1']])
