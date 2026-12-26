"""Validate raw measurements, aggregate counts and draw the network figures."""
from pathlib import Path
import csv
import math
import sys
import statistics as st
from collections import defaultdict

root = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1]) if len(sys.argv)>1 else root/'results'/'network'
profiles = ['excellent','normal','weak','critical','collapse','recovery','unstable']
profiles2 = profiles + ['randomLoss','burstLoss']
methods = ['Auto','ABR-fit','ROI-10','ROI-15','ROI-25','ROI-60']
colors = ['#007e77','#bd5419','#465d99','#7a5087','#a87900','#657681']


# Read the measured rows. Keep photo names as text and turn counts into numbers.
def read(name):
    def value(s):
        if s in ('true','false'):
            return int(s=='true')
        try:
            return float(s) if '.' in s and not s.endswith('.jpg') else int(s)
        except ValueError:
            return s
    with (folder/(name+'.csv')).open(newline='', encoding='utf8') as f:
        return [{k:value(v) for k,v in row.items()} for row in csv.DictReader(f)]


# Write a new table in the working folder, using the first row for headings.
def write(name, rows):
    with (folder/(name+'.csv')).open('w',newline='',encoding='utf8') as f:
        w=csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
        w.writeheader()
        w.writerows(rows)


# Put rows with the same settings together before comparing them.
def group(rows,*keys):
    groups=defaultdict(list)
    for row in rows:
        groups[tuple(row[k] for k in keys)].append(row)
    return groups


# Add one column across all photos in a group.
def total(items,key):
    return sum(r[key] for r in items)


# Leave an empty cell when there is no denominator.
def ratio(n,d):
    return round(100*n/d,2) if d else None


# Catch impossible box counts or a payload bigger than its cap.
def check(rows):
    for r in rows:
        assert 0<r['bytes']<=1000*r['budget']
        assert 0<=r['smallTP']<=min(r['tp'],r['small'])
        assert r['fn']>=r['small']-r['smallTP']>=0 and r['fp']>=0


# Pool hits across photos so every labeled swimmer counts once.
def detection(rows):
    tp=total(rows,'tp')
    n=tp+total(rows,'fn')
    small=total(rows,'small')
    return dict(frames=len(rows),meanKB=round(total(rows,'bytes')/len(rows)/1000,2),
                tp=tp,labels=n,fp=total(rows,'fp'),recall=ratio(tp,n),
                precision=ratio(tp,tp+total(rows,'fp')),smallTP=total(rows,'smallTP'),
                small=small,smallRecall=ratio(total(rows,'smallTP'),small))


# Check matched bytes and trial pairs, then rebuild the four network tables.
def summarise():
    codec=read('codec_frames')
    live=read('live_frames')
    runs=read('replay_runs')
    trace=read('budget_trace')
    check(codec+live)
    assert len(codec)==678 and len(live)==120 and len(runs)==1080 and len(trace)==360
    for name,n in [('pilot',40),('glare',10),('extra',23)]:
        g=[r for r in codec if r['group']==name]
        assert len({r['name'] for r in g})==n
        for rows in group(g,'name','budget').values():
            assert len(rows)==3 and {r['method'] for r in rows}=={'ROI-v3','ABR-fit','Progressive'}
            assert len({(r['tp']+r['fn'],r['small']) for r in rows})==1
            assert max(r['bytes'] for r in rows)==next(r['bytes'] for r in rows if r['method']=='ROI-v3')
    assert not ({r['name'] for r in codec if r['group']=='extra'} & {r['name'] for r in codec if r['group']=='pilot'})
    c=[dict(group=g,budget=b,method=m,**detection(rows)) for (g,b,m),rows in group(codec,'group','budget','method').items()]
    for r in c:
        if r['group']=='pilot':
            assert (r['labels'],r['small'])==(196,167)
    subsets=[]
    for (budget,method),rows in group([r for r in codec if r['group']=='pilot'],'budget','method').items():
        for title,predicate in [('no-swimmer',lambda n:n==0),('crowd',lambda n:n>=6)]:
            selected=[r for r in rows if predicate(r['tp']+r['fn'])]
            subsets.append(dict(subset=title,budget=budget,method=method,**detection(selected)))
    write('subgroups',subsets)
    timed=[r for r in live if r['profile']!='preview']
    preview=[r for r in live if r['profile']=='preview']
    assert len(preview)==8 and sum(r['fallback'] for r in preview)==4
    assert all(r['fallback']==r['dropped'] and r['previewBytes'] and not r['failed'] for r in preview)
    for pair in group(timed,'profile','index').values():
        assert len(pair)==2 and pair[0]['name']==pair[1]['name']
        assert {r['method'] for r in pair}=={'ROI-v3','ABR-fit'}
        assert max(r['bytes'] for r in pair)==next(r['bytes'] for r in pair if r['method']=='ROI-v3')
    t=[]
    for (p,m),rows in group(timed,'profile','method').items():
        assert p in profiles and len(rows)==8
        assert all(0<r['ackMs']<=r['totalMs'] and not r['failed'] for r in rows)
        times=sorted(r['totalMs'] for r in rows)
        ontime=[r for r in rows if r['totalMs']<=1500]
        a=detection(rows)
        t.append(dict(profile=p,method=m,**a,medianMs=st.median(times),maxMs=max(times),
                      meanAckMs=round(st.mean(r['ackMs'] for r in rows),1),
                      effectiveMbps=round(.008*total(rows,'bytes')/total(rows,'ackMs'),3),
                      onTimeFrames=len(ontime),onTimeRecall=ratio(total(ontime,'tp'),a['labels'])))
    s=[]
    for (p,m),rows in group(runs,'profile','method').items():
        assert p in profiles2 and m in methods
        assert len(rows)==20 and {r['seed'] for r in rows}==set(range(1,21))
        assert all(r['frames']==40 and r['labels']==196 and r['small']==167 and
                   0<=r['onTimeTP']<=r['tp']<=196 and 0<=r['late']+r['drops']<=40 for r in rows)
        n=total(rows,'frames')
        drops=total(rows,'drops')
        s.append(dict(profile=p,method=m,attempts=n,
                      meanKB=round(total(rows,'bytes')/n/1000,2),
                      effectiveMbps=round(.008*total(rows,'arrivedBytes')/total(rows,'linkMs'),3),
                      meanDeliveredMs=round(total(rows,'totalMs')/(n-drops),1),
                      dropPct=ratio(drops,n),missPct=ratio(total(rows,'late')+drops,n),
                      recall=ratio(total(rows,'tp'),total(rows,'labels')),
                      onTimeRecall=ratio(total(rows,'onTimeTP'),total(rows,'labels')),
                      smallRecall=ratio(total(rows,'smallTP'),total(rows,'small'))))
    assert len(s)==54 and len(t)==14
    for name,rows in [('codec_summary',c),('live_summary',t),('replay_summary',s)]:
        write(name,rows)
    print('PASS: 678 encodings, 120 WebRTC attempts, 43,200 simulated frame attempts.')
    return c,t,s,trace,codec


# Draw timing, detection, budget and loss plots from the checked rows.
def plot(c,t,s,trace,codec):
    import matplotlib
    matplotlib.use('Agg')
    from matplotlib import pyplot as plt
    from matplotlib.ticker import PercentFormatter
    plt.rcParams.update({'font.family':'DejaVu Sans','font.size':10,'axes.spines.top':False,
                         'axes.spines.right':False,'axes.spines.left':False,'axes.spines.bottom':False,
                         'axes.labelcolor':'#274657','text.color':'#143243','xtick.color':'#36515f',
                         'ytick.color':'#36515f','xtick.major.size':0,'ytick.major.size':0})
    def style(ax):
        ax.set_axisbelow(True)
        ax.grid(axis='y',color='#dce5e8')
        ax.yaxis.set_major_formatter(PercentFormatter(100,0))
    def finish(fig,title,subtitle,note,file):
        fig.text(.06,.945,title,fontsize=17,weight='bold',va='top')
        fig.text(.06,.88,subtitle,fontsize=10,va='top')
        fig.text(.06,.046,note,fontsize=9,color='#46616f')
        fig.savefig(folder/(file+'.png'),dpi=155,facecolor='white')
        plt.close(fig)
    fig,axes=plt.subplots(1,2,figsize=(11,5.3))
    fig.subplots_adjust(left=.075,right=.97,top=.71,bottom=.2,wspace=.22)
    for ax,g,title in zip(axes,['pilot','extra'],['Original 40 photos','23 photos from four other videos']):
        style(ax)
        budgets=[10,15,25,60] if g=='pilot' else [10,25]
        for j,m in enumerate(['ROI-v3','ABR-fit','Progressive']):
            rows=[r for r in c if r['group']==g and r['method']==m]
            ax.bar([i+(j-1)*.25 for i in range(len(rows))],[r['recall'] for r in rows],.23,color=colors[j],label=m)
        ax.set_xticks(range(len(budgets)),[str(b)+' KB' for b in budgets])
        ax.set_ylim(0,100)
        ax.set_title(title,fontsize=11,loc='left',weight='bold',pad=10)
    fig.legend(*axes[0].get_legend_handles_labels(),loc='lower center',bbox_to_anchor=(.5,.082),ncol=3,frameon=False)
    finish(fig,'Swimmer recall at matched payload limits','Full reconstructions, no loss. Both uniform encoders may spend up to the actual ROI payload.',
           'Each panel pools swimmer labels across its photos. Nearby video frames can contain the same person.','codec_comparison')
    fig,axes=plt.subplots(2,1,figsize=(11,7),sharex=True)
    fig.subplots_adjust(left=.09,right=.97,top=.77,bottom=.15,hspace=.32)
    for ax,key,title in zip(axes,['medianMs','onTimeRecall'],['Median time to result (ms)','Labels detected by 1.5 s']):
        style(ax)
        ax.set_title(title,loc='left',fontsize=11,weight='bold')
        for j,m in enumerate(['ROI-v3','ABR-fit']):
            vals=[next(r[key] for r in t if r['profile']==p and r['method']==m) for p in profiles]
            ax.bar([i+(j-.5)*.36 for i in range(7)],vals,.34,label=m,color=colors[j])
        if key=='medianMs':
            ax.yaxis.set_major_formatter('{x:.0f}')
            ax.axhline(1500,color='#394761',ls='--',lw=1)
        else:
            ax.set_ylim(0,100)
    axes[1].set_xticks(range(7),['8 Mbps','2 Mbps','0.5 Mbps','0.25 Mbps','Collapse','Recovery','Unstable'])
    fig.legend(*axes[0].get_legend_handles_labels(),loc='upper right',bbox_to_anchor=(.97,.855),ncol=2,frameon=False)
    finish(fig,'Local WebRTC delivery and detection','Eight paired photos per profile. Measured browser times include simulated pacing and 50 ms added delay.',
           'ROI includes scouting. ABR receives the byte limit directly. The dashed line marks the 1.5 s target.','timing')
    fig,axes=plt.subplots(1,2,figsize=(11,5.3))
    fig.subplots_adjust(left=.075,right=.97,top=.72,bottom=.22,wspace=.25)
    for ax,p in zip(axes,['collapse','recovery']):
        rows=[r for r in trace if r['profile']==p]
        ax.step(range(1,41),[r['budget'] for r in rows],where='mid',lw=2.5,color=colors[0])
        ax.set_yticks([10,15,25,60])
        ax.set_ylim(5,65)
        ax.axvline(20.5,color=colors[1],ls='--')
        ax.set_title('4 → 0.3 Mbps' if p=='collapse' else '0.3 → 4 Mbps',loc='left',weight='bold')
        ax.grid(axis='y',color='#dce5e8')
        ax.set_xlabel('Frame number')
        ax.set_ylabel('Cap (KB)')
    finish(fig,'How the automatic budget responds','Simulated replay, seed 1. The link changes after frame 20. Decisions use only prior feedback.',
           'All sequences start at 25 KB. Actual JPEG sizes and delay can produce different caps at the same configured bandwidth.','adaptation')
    fig,ax=plt.subplots(figsize=(11,5.4))
    fig.subplots_adjust(left=.09,right=.97,top=.75,bottom=.23)
    style(ax)
    for j,b in enumerate([10,15,25,60]):
        g=[r for r in codec if r['group']=='pilot' and r['method']=='ROI-v3' and r['budget']==b]
        ys=[sum(r['smallTP']*(1-p/100)**math.ceil(r['bytes']/12000) for r in g)/167*100 for p in range(21)]
        ax.plot(range(21),ys,color=colors[j],label=str(b)+' KB',lw=2.6)
    ax.axvline(2.843,color='#526976',ls='--')
    ax.set_xticks(range(0,21,2))
    ax.set_xlabel('Independent application chunk loss (%)')
    ax.set_ylabel('Expected small-swimmer recall')
    ax.legend(ncol=4,frameon=False)
    finish(fig,'Smaller frames can survive more simulated loss','40 photos, 167 small swimmer instances. The dashed line marks the 10 KB and 25 KB crossover.',
           'Analytical expectation for all-or-nothing frames with 12 KB chunks. Preview recovery is disabled.','loss_curve')


if __name__=='__main__':
    plot(*summarise())
