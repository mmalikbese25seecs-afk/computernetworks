"""Check the exported graphs against the original PyTorch model on a real image."""
from pathlib import Path
import torch, cv2
import numpy as np
import onnxruntime as ort
from ultralytics import YOLO

torch.set_num_threads(2)
photo = cv2.imread('../results/fig_dataset_samples.png')
# Both models need the same RGB image with channels first and values from 0 to 1.
image = cv2.resize(photo,(640,640))[:,:,::-1].transpose(2,0,1)[None].astype('float32')/255
for role,checkpoint in [('scout','scout_yolov8n'),('receiver','baseline_best')]:
    model = YOLO(f'../models/{checkpoint}.pt').model.eval()
    with torch.no_grad():
        expected = model(torch.from_numpy(image))[0].numpy()
    actual = ort.InferenceSession(f'public/models/{role}.onnx',providers=['CPUExecutionProvider']).run(None,{'images':image})[0]
    print(role,'max coordinate difference',abs(expected[:,:4]-actual[:,:4]).max(),
          'max class score difference',abs(expected[:,4:]-actual[:,4:]).max())
    np.testing.assert_allclose(actual[:,4:],expected[:,4:],atol=0.0001)
    np.testing.assert_allclose(actual[:,:4],expected[:,:4],atol=0.1)
