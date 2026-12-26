"""Select thresholds on dev then evaluate on the separate labeled sample.
The scout prioritizes recall (F2). The ground station uses balanced F1.
"""
from demo_tune import ROOT, DATA, models, YOLO, cv2, json
from collections import defaultdict
import metrics

# Keep low-score guesses too so each threshold can use the same detections.
def collect(model,split):
    rows=[]
    for path in sorted((DATA/'images'/split).glob('*.jpg')):
        frame=cv2.imread(str(path))
        h,w=frame.shape[:2]
        truth=metrics.read_gt_boxes(str(DATA/'labels'/split/(path.stem+'.txt')),w,h,[0])
        variants=[('clean',frame)]
        if split=='val':
            jpeg=cv2.imdecode(cv2.imencode('.jpg',frame,[cv2.IMWRITE_JPEG_QUALITY,30])[1],cv2.IMREAD_COLOR)
            variants.append(('jpeg30',jpeg))
        for name,image in variants:
            pred=model.predict(image,device='cpu',conf=.05,imgsz=640,iou=.5,rect=False,verbose=False)[0].boxes
            rows.append((name,truth,[row[:5] for row in pred.data.tolist() if int(row[5])==0]))
    return rows

# Count hits again at one threshold. F2 puts more weight on missed swimmers.
def score(rows,threshold):
    stats=defaultdict(lambda:[0,0,0])
    for name,truth,boxes in rows:
        triple=metrics.match_boxes(truth,[b for b in boxes if b[4]>=threshold])
        stats[name]=[a+b for a,b in zip(triple,stats[name])]
    return {k:dict(metrics.summarize(tp,fn,fp),f1=round(2*tp/max(1,2*tp+fn+fp),4),
             f2=round(5*tp/max(1,5*tp+4*fn+fp),4)) for k,(tp,fn,fp) in stats.items()}

if __name__=='__main__':
    for role,base in models.items():
        default=.1 if role=='scout' else .25
        key='f2' if role=='scout' else 'f1'
        for name,path in [('original',ROOT/'models'/(base+'.pt')),('tuned',ROOT/'runs/demo'/role/'weights/best.pt')]:
            model=YOLO(str(path))
            dev=collect(model,'dev')
            # Pick the confidence on dev first. Validation only checks that choice.
            best=max([default,.08,.10,.15,.20,.25,.30,.35,.4],key=lambda th:score(dev,th)['clean'][key])
            val=collect(model,'val')
            result={'role':role,'weights':name,'threshold':best,'calibrated':score(val,best),'default':score(val,default)}
            print(result,flush=True)
            (ROOT/'runs/demo'/f'calibration-{role}-{name}.json').write_text(json.dumps(result,indent=2))
