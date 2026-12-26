"""CPU transfer learning for the live demo, separate from the original experiments.
Run demo_data.py first. Each model sees only images from the training split.
"""
from pathlib import Path
import os, json, random, shutil
ROOT = Path(__file__).resolve().parents[1]
os.environ.update(YOLO_OFFLINE='true',YOLO_CONFIG_DIR=str(ROOT/'.tools'),MPLCONFIGDIR=str(ROOT/'.tools'))
import torch, cv2, yaml
from ultralytics import YOLO

DATA=ROOT/'data'
torch.set_num_threads(4)
cv2.setNumThreads(1)
models={'scout':'scout_yolov8n','receiver':'baseline_best'}

# Set aside 16 training photos to pick the checkpoint. Keep validation separate.
def setup():
    train=sorted((DATA/'images/train').glob('*.jpg'))
    rng=random.Random(353)
    rng.shuffle(train)
    assert len(train)>=64
    # Reserve 16 train frames for checkpoint selection. Official val stays untouched.
    for split,files in [('fit',train[16:]),('dev',train[:16])]:
        for kind in ['images','labels']: (DATA/kind/split).mkdir(exist_ok=True)
        for i,p in enumerate(files):
            target=DATA/'images'/split/p.name
            if i%2:
                img=cv2.imread(str(p))
                quality=rng.choice([20,30,40,60])
                if not cv2.imwrite(str(target),img,[cv2.IMWRITE_JPEG_QUALITY,quality]):
                    raise OSError('Could not save '+str(target))
            else: shutil.copyfile(p,target)
            shutil.copyfile(DATA/'labels/train'/(p.stem+'.txt'),DATA/'labels'/split/(p.stem+'.txt'))
    config=yaml.safe_load((DATA/'demo.yaml').read_text())
    config.update(train='images/fit',val='images/dev')
    (DATA/'fit.yaml').write_text(yaml.safe_dump(config))

# Train only the last part of the detector for four passes over the fitting photos.
def tune(role):
    model=YOLO(str(ROOT/'models'/(models[role]+'.pt')))
    # Keep the pretrained visual features fixed. Only adjust YOLO's detection head.
    model.train(data=str(DATA/'fit.yaml'),project=str(ROOT/'runs/demo'),name=role,exist_ok=True,
        imgsz=640,epochs=4,device='cpu',workers=0,batch=4,freeze=22,optimizer='AdamW',
        lr0=0.0003,lrf=0.25,nbs=8,warmup_epochs=0.5,warmup_bias_lr=0.0003,seed=353,plots=False,amp=False,verbose=False,
        mosaic=0.25,close_mosaic=1,scale=0.25,fliplr=0.5,flipud=0.25,translate=0.05,
        hsv_h=0.01,hsv_s=0.35,hsv_v=0.3,patience=4)
    print('Finished',role,flush=True)

if __name__=='__main__':
    setup()
    for role in models: tune(role)
