"""Run from web/ with the trusted project checkpoints in ../models/."""
from pathlib import Path
import shutil
import numpy as np
import onnxruntime as ort
from ultralytics import YOLO

target = Path("public/models")
target.mkdir(exist_ok=True, parents=True)
for name, checkpoint in [("scout", "scout_yolov8n"), ("receiver", "baseline_best")]:
    model = YOLO(f"../models/{checkpoint}.pt")
    assert model.names[0] == "swimmer" and len(model.names) == 5
    path = model.export(format="onnx", imgsz=640, opset=17, dynamic=False,
                        simplify=False, device="cpu", batch=1)
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    prediction = session.run(None, {"images": np.zeros((1,3,640,640), np.float32)})[0]
    # One batch, four box values plus five class scores, 8400 candidate positions.
    assert prediction.shape == (1,9,8400) and np.isfinite(prediction).all()
    shutil.move(path, target / (name + ".onnx"))
    print(name, model.names, prediction.shape)
