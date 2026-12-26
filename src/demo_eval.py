"""Compare frozen originals and fine-tuned candidates on held-out SeaDronesSee frames."""
from demo_tune import ROOT, DATA, models, YOLO, cv2, json
import metrics
import sys

# Check the same labels twice, first on the input and then on a quality-30 JPEG.
def evaluate(role,weights):
    detector=YOLO(str(weights))
    totals={'clean':[0,0,0],'jpeg30':[0,0,0]}
    for path in sorted((DATA/'images/val').glob('*.jpg')):
        frame=cv2.imread(str(path))
        h,w=frame.shape[:2]
        truth=metrics.read_gt_boxes(str(DATA/'labels/val'/(path.stem+'.txt')),w,h,[0])
        jpeg=cv2.imdecode(cv2.imencode('.jpg',frame,[cv2.IMWRITE_JPEG_QUALITY,30])[1],cv2.IMREAD_COLOR)
        for variant,image in [('clean',frame),('jpeg30',jpeg)]:
            pred=detector.predict(image,device='cpu',conf=.10 if role=='scout' else .25,
                imgsz=640,iou=.7,rect=False,verbose=False)[0].boxes
            guesses=[row[:5] for row in pred.data.tolist() if int(row[5])==0]
            totals[variant]=[a+b for a,b in zip(totals[variant],metrics.match_boxes(truth,guesses))]
    return {k:dict(metrics.summarize(*v),f1=round(2*v[0]/max(1,2*v[0]+v[1]+v[2]),4)) for k,v in totals.items()}

if __name__=='__main__':
    counts=len(list((DATA/'images/val').glob('*.jpg')))
    assert counts>=24
    for role,base in models.items():
        for label,path in [('original',ROOT/'models'/(base+'.pt')),('tuned',ROOT/'runs/demo'/role/'weights/best.pt')]:
            if not path.exists(): continue
            out=ROOT/'runs/demo'/(role+'-'+label+'.json')
            out.parent.mkdir(exist_ok=True,parents=True)
            if out.exists() and out.stat().st_mtime>path.stat().st_mtime: continue
            result=dict(role=role,checkpoint=label,validation_frames=counts,results=evaluate(role,path))
            print(result,flush=True)
            out.write_text(json.dumps(result,indent=2))
