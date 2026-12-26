"""Audit packet trials, WebRTC preview trials and compressed-image AP. No ML runtime needed."""
from collections import defaultdict
import csv
import json
import math
import random
from pathlib import Path
from statistics import mean, median
from argparse import ArgumentParser
from udp_lab import PROFILES, POLICIES, ROOT


# Use all the listed columns as a key, e.g. photo, budget and repeat.
def groups(rows,*fields):
    bucket=defaultdict(list)
    for r in rows:
        bucket[tuple(r[k] for k in fields)].append(r)
    return bucket


# Load the recorded rows in their original order for the seeded comparison.
def read(path):
    with path.open(newline='',encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))


# Keep the column order the same on every run.
def save(path,rows):
    with path.open('w',newline='',encoding='utf-8') as f:
        w=csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
        w.writeheader()
        w.writerows(rows)


# Return the common area of two boxes divided by the area covered by either.
def iou(a,b):
    area=1.
    for pos,dim in [('x','w'),('y','h')]:
        area*=max(0,min(a[pos]+a[dim],b[pos]+b[dim])-max(a[pos],b[pos]))
    return area/(a['w']*a['h']+b['w']*b['h']-area)


def ap(rows,threshold):
    """One swimmer class. Pooled score ranking, one match per label per image."""
    labels=sum(len(r['truth']) for r in rows)
    preds=sorted(((d['score'],i,d) for i,r in enumerate(rows) for d in r['pred']),
                 key=lambda x:-x[0])
    used=set()
    envelope=[0.]*101
    for rank,(_,i,d) in enumerate(preds,1):
        best,j=max(((iou(d,b),j) for j,b in enumerate(rows[i]['truth']) if (i,j) not in used),
                   default=(0,None))
        if best>=threshold:
            used.add((i,j))
            recall=100*len(used)//labels
            envelope[recall]=max(envelope[recall],len(used)/rank)
    # Work backwards to keep the best precision at or above each recall level.
    for j in range(99,-1,-1):
        envelope[j]=max(envelope[j],envelope[j+1])
    return mean(envelope)


# Check that both methods used the same labels and that JPEG fit the ROI size.
def quality(rows):
    assert len(rows)==252
    for group,n in [('pilot',40),('extra',23)]:
        assert len({r['name'] for r in rows if r['group']==group})==n
    for (_,cap),g in groups(rows,'name','cap').items():
        assert len(g)==2 and {r['method'] for r in g}=={'JPEG','ROI'}
        assert g[0]['truth']==g[1]['truth']
        by={r['method']:r['bytes'] for r in g}
        assert by['JPEG']<=by['ROI']<=cap*1000
    report=[]
    for (group,cap,method),g in groups(rows,'group','cap','method').items():
        aps=[ap(g,i/100) for i in range(50,96,5)]
        tp,fn,fp=(sum(r[k] for r in g) for k in ('tp','fn','fp'))
        assert tp+fn==sum(len(r['truth']) for r in g)
        report.append(dict(group=group,cap=cap,method=method,images=len(g),bytes=round(mean(r['bytes'] for r in g)),
          tp=tp,fn=fn,fp=fp,recall=round(100*tp/(tp+fn),2),precision=round(100*tp/(tp+fp),2),
          AP50=round(100*aps[0],2),AP50_95=round(100*mean(aps),2),
          psnr=round(mean(r['psnr'] for r in g),2),ssim=round(mean(r['ssim'] for r in g),4)))
    return report


# Take the first ranked time covering at least 95% of completed transfers.
def p95(sample):
    return round(sorted(sample)[math.ceil(.95*len(sample))-1],2) if sample else ''


# Count every attempt for success rate. Only finished transfers have a delivery time.
def summarize_udp(rows):
    assert len(rows)==16000
    pairs=groups(rows,'profile','repeat','name','method','cap')
    for (profile,rep,name,method,cap),g in pairs.items():
        assert len(g)==5 and {r['policy'] for r in g}==set(POLICIES)
        assert len({(r['bytes'],r['tp'],r['fn']) for r in g})==1
        assert profile in PROFILES and 0<=int(rep)<5
        assert method in ('ROI','JPEG') and cap in ('10','25')
        for r in g:
            assert int(r['complete'])==int(bool(r['deliveryMs']))
            assert not r['ackMs'] or (r['deliveryMs'] and float(r['ackMs'])>=float(r['deliveryMs']))
            if profile in ('clear','weak'):
                assert r['complete']=='1' and r['queueDrops']==r['lossDrops']=='0'
    report=[]
    for (profile,policy),g in groups(rows,'profile','policy').items():
        assert len(g)==640 and len({r['name'] for r in g})==32
        assert len(groups(g,'repeat','method','cap'))==20
        delivered=[float(r['deliveryMs']) for r in g if r['deliveryMs']]
        total=lambda field:sum(int(r[field]) for r in g)
        # A correct detection is useful here only when its frame arrived by 500 ms.
        ontime=sum(int(r['tp']) for r in g if r['deliveryMs'] and float(r['deliveryMs'])<=500)
        report.append(dict(profile=profile,policy=policy,n=len(g),delivered=len(delivered),
          success=round(100*len(delivered)/len(g),2),ack=sum(bool(r['ackMs']) for r in g),
          p50=round(median(delivered),2),p95=p95(delivered),appBytes=total('bytes'),
          ipBytes=total('forwardBytes')+total('reverseBytes'),
          overhead=round(100*((total('forwardBytes')+total('reverseBytes'))/total('bytes')-1),2),
          delivered500Pct=round(100*sum(t<=500 for t in delivered)/len(g),2),
          availableRecall500=round(100*ontime/(total('tp')+total('fn')),2),
          queueDrops=total('queueDrops'),randomDrops=total('lossDrops'),
          reconstructed=total('recovered'),repairs=total('repairs')))
    assert len(report)==25
    return sorted(report,key=lambda r:(list(PROFILES).index(r['profile']),POLICIES.index(r['policy'])))


# Resample whole photos so repeats of one scene stay together in each draw.
def paired(rows):
    output=[]
    rng=random.Random(353)
    for (profile,),g in groups(rows,'profile').items():
        # Pair protocols on the same frame, group repeats/caps/codecs by photo.
        photos=list(groups(g,'name').values())
        for method in POLICIES[1:]:
            diffs=[]
            for photo in photos:
                block=groups(photo,'policy')
                assert all(len(block[k,])==20 for k in POLICIES)
                def pct(key):
                    return 100*mean(int(r['complete']) for r in block[key,])
                diffs.append(pct(method)-pct('plain'))
            draws=sorted(sum(rng.choices(diffs,k=32))/32 for _ in range(5000))
            output.append(dict(profile=profile,policy=method,photoCount=32,
                               deltaPP=round(mean(diffs),2),lowPP=round(draws[125],2),highPP=round(draws[4875],2)))
    return output


# Pair preview on and off for the same photo, rate and repeat.
def early_results(rows):
    assert len(rows)==96
    for key,g in groups(rows,'rate','name','rep').items():
        assert len(g)==2 and {r['early'] for r in g}=={'0','1'}
        assert len({(r['bytes'],r['tp'],r['fn'],r['fp']) for r in g})==1
    output=[]
    for (rate,scan),g in groups(rows,'rate','early').items():
        assert len(g)==24 and len({r['name'] for r in g})==8
        times=[int(r['sendMs']) for r in g]
        early=[r for r in g if int(r['earlyMs'])]
        assert all(r['early']=='1' and int(r['earlyMs'])<int(r['sendMs']) for r in early)
        leads=[int(r['sendMs'])-int(r['earlyMs']) for r in early if int(r['earlyTP'])]
        total=lambda k:sum(int(r[k]) for r in g)
        output.append(dict(mbps=rate,early=scan,n=len(g),previewFrames=sum(int(r['previewBytes'])>0 for r in g),
                           replies=len(early),matchedFrames=len(leads),earlyTP=total('earlyTP'),earlyFP=total('earlyFP'),
                           medianLead=median(leads) if leads else '',medianFinal=median(times),
                           p95Final=p95(times),finalTP=total('tp'),labels=total('tp')+total('fn')))
    assert len(output)==4
    return output


# Check every packet trial against its photo row before writing or checking the tables.
def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--input',type=Path,default=ROOT/'runs/transport')
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    folder=args.input
    read_json=[json.loads(s) for s in (folder/'detections.jsonl').read_text().splitlines()]
    udp=read(folder/'udp.csv')
    lookup={(r['name'],str(r['cap']),r['method']):r for r in read_json}
    for r in udp:
        original=lookup[r['name'],r['cap'],r['method']]
        assert all(str(original[k])==r[k] for k in ('group','bytes','tp','fn','fp'))
    for name,table in [('quality',quality(read_json)),('transport',summarize_udp(udp)),
                       ('paired',paired(udp)),('preview',early_results(read(folder/'early.csv')))]:
        dest=folder/(name+'_summary.csv')
        if args.check:
            assert read(dest)==[{k:str(v) for k,v in row.items()} for row in table],name
        else:
            save(dest,table)
        print(name,len(table),'rows OK')


if __name__=='__main__':
    main()
