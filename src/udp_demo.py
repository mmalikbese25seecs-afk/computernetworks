"""Run the public sample through 25 independent localhost link trials."""
import argparse
import hashlib
import json
import statistics
from udp_lab import ROOT, PROFILES, POLICIES, Trial, batch


# Send the bundled frame five times per method. Only the link profile changes between runs.
def demo(profile):
    payload=(ROOT/'results/transport/sample.frame').read_bytes()
    header=json.loads(payload.split(b'\n',1)[0])
    if header['method']!='ROI-v3' or not 0<len(payload)<=25000:
        raise ValueError('Invalid demo fixture')
    info=dict(group='demo',name='sample',cap=25,method='ROI',bytes=len(payload),tp=0,fn=0,fp=0,
              sha256=hashlib.sha256(payload).hexdigest())
    # Share the seed across methods in a repeat. The next repeat gets a new seed.
    trials=[]
    for rep in range(5):
        for policy in POLICIES:
            trials.append(Trial(len(trials)+1,info,payload,policy,profile,rep,353+rep))
    # Keep each burst within typical server receive buffers, even on small hosts.
    rows=[]
    for offset in range(0,len(trials),len(POLICIES)):
        rows.extend(batch(trials[offset:offset+len(POLICIES)]))
    summary=[]
    for policy in POLICIES:
        items=[r for r in rows if r['policy']==policy]
        times=[r['deliveryMs'] for r in items if r['complete']]
        summary.append(dict(policy=policy,complete=len(times),onTime=sum(t<=500 for t in times),
            drops=sum(r['lossDrops']+r['queueDrops'] for r in items),
            recovered=sum(r['recovered'] for r in items),repairs=sum(r['repairs'] for r in items),
            median=round(statistics.median(times),1) if times else None,
            sent=sum(r['forwardBytes']+r['reverseBytes'] for r in items)))
    return dict(profile=profile,bytes=len(payload),sha256=info['sha256'],results=summary)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile',choices=PROFILES)
    print(json.dumps(demo(parser.parse_args().profile)))
