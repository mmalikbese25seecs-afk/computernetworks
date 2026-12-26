"""Fetch a small labeled SeaDronesSee subset. Use the official train and val split."""
from pathlib import Path
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from random import Random
from urllib.parse import quote
import io, json, zipfile, subprocess
import cv2, numpy as np

root = Path(__file__).resolve().parents[1]/'data'
base = 'https://www.kaggle.com/api/v1/datasets/download/ubiratanfilho/sds-dataset/'
names = ['swimmer','boat','jetski','life_saving_appliances','buoy']

# Kaggle may send one file or a ZIP holding that file. Return the file bytes.
def download(name):
    data = subprocess.check_output(['curl','-fsSL','--retry','1','--max-filesize','15000000','--max-time','60',base+quote('compressed/'+name,safe='')])
    if data.startswith(b'PK'):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            data=z.read(z.namelist()[0])
    return data

# Use seed 353 to pick a mix of large, small and no-swimmer scenes.
def sample(split,limit):
    p = root/(split+'.json')
    if not p.exists():
        p.write_bytes(download('annotations/instances_'+split+'.json'))
    data=json.loads(zipfile.ZipFile(p).read('instances_'+split+'.json') if zipfile.is_zipfile(p) else p.read_bytes())
    assert [a['name'] for a in data['categories'][1:]] == names
    boxes=defaultdict(list)
    for a in data['annotations']:
        if 1<=a['category_id']<=5 and a['area']>0:
            boxes[a['image_id']].append((a['category_id']-1,*a['bbox']))
    rng=Random(353)
    rng.shuffle(data['images'])
    # Balance larger swimmers, small swimmers and frames without swimmers.
    groups=[[],[],[]]
    for row in data['images']:
        if max(row['width'],row['height'])>4000: continue
        labels=boxes[row['id']]
        if not labels: continue
        size=max([max(b[3:])/max(row['width'],row['height']) for b in labels if b[0]==0],default=0)
        groups[0 if size>.035 else 1 if size else 2].append((split,row,labels))
    chosen=[]
    for group,count in zip(groups,[limit//2,limit*3//8,limit//8]):
        selected=[]
        for distance in [24,6,0]:
            for item in group:
                if len(selected)>=count: break
                if all(abs(item[1]['id']-s[1]['id'])>distance for s in selected): selected.append(item)
        chosen.extend(selected)
    rng.shuffle(chosen)
    return chosen

# Resize one photo, clip its boxes and save the labels with the same file stem.
def fetch(item):
    split,row,labels=item
    file=str(row['id'])+'.jpg'
    dest=root/'images'/split/file
    txt=root/'labels'/split/(str(row['id'])+'.txt')
    if dest.exists() and txt.exists(): return True
    try:
        img=cv2.imdecode(np.frombuffer(download('images/'+split+'/'+file),np.uint8),cv2.IMREAD_COLOR)
        w,h=row['width'],row['height']
        assert img is not None and abs(img.shape[1]/img.shape[0]-w/h)<.02
        scale=min(1,1280/max(img.shape[:2]))
        if scale<1: img=cv2.resize(img,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        lines=[]
        for c,x,y,bw,bh in labels:
            l,t,r,b=max(0,x),max(0,y),min(w,x+bw),min(h,y+bh)
            if r>l and b>t:
                lines.append(f'{c} {(l+r)/(2*w)} {(t+b)/(2*h)} {(r-l)/w} {(b-t)/h}')
        txt.write_text('\n'.join(lines))
        if not cv2.imwrite(str(dest),img,[cv2.IMWRITE_JPEG_QUALITY,95]):
            raise OSError('Could not write the image')
        return True
    except Exception as error:
        print('Skipped',file,type(error).__name__,flush=True)
        return False

if __name__=='__main__':
    cv2.setNumThreads(1)
    for kind in ['images','labels']:
        for split in ['train','val']: (root/kind/split).mkdir(parents=True,exist_ok=True)
    (root/'demo.yaml').write_text('path: '+root.as_posix()+'\ntrain: images/train\nval: images/val\nnames: '+json.dumps(names)+'\n')
    jobs=sample('train',96)+sample('val',40)
    Random(42).shuffle(jobs)
    done=0
    with ThreadPoolExecutor(5) as pool:
        for i,success in enumerate(pool.map(fetch,jobs)):
            done+=success
            if (i+1)%10==0: print('Processed',i+1,'saved',done,flush=True)
    print('Saved',done,'out of',len(jobs))
    if done!=136:
        raise SystemExit('Incomplete subset. Rerun to fetch the missing files.')
