"""
experiments.py - Stage 3 experiments. Finished rows are skipped on a rerun.
"""
import os, time
import cv2
import numpy as np
import pandas as pd
import matplotlib
import matplotlib.pyplot as plt
import metrics, streaming, roi_streaming, roi_v2, netsim

FRACTIONS = [0.2, 0.35, 0.5, 0.75, 1.0, 1.5]


class Ctx:
    """Everything the experiments share."""
    def __init__(self, model, yolo_dir, out_dir, n_frames=150):
        self.model, self.out = model, out_dir
        os.makedirs(out_dir, exist_ok=True)
        self.victims = metrics.victim_ids_from_yaml(f'{yolo_dir}/data.yaml')
        self.items = metrics.frames_with_victims(metrics.list_items(yolo_dir), self.victims, n_frames)
        self.ref = streaming.reference_bytes(self.items)
        self.scouts = {}                       # cached scout detections (model weights + conf)

    # Multiply each link value by the usual JPEG size to get bytes per frame.
    def budgets(self, seed):
        return streaming.make_bandwidth_trace(len(self.items), seed) * self.ref

    # Pick the method and reuse scout boxes only for the same model and threshold.
    def encoder(self, name, budgets, scout=None, key='s', conf=0.10, **kw):
        scout = scout or self.model
        if name == 'ABR':
            return streaming.abr_encoder(budgets)
        if name == 'ABR+scale':
            return roi_v2.abr_scaled_encoder(budgets)
        cache = self.scouts.setdefault((key, conf), {})
        if name == 'ROI-v1':
            return roi_streaming.roi_encoder(scout, self.victims, budgets, conf, cache=cache)
        return roi_v2.roi2_encoder(scout, self.victims, budgets, conf, cache=cache,
                                   copies=2 if name == 'ROI-v2+UEP' else 1, **kw)


def resume(path, keys, jobs):
    """jobs = list of (key tuple, function returning a dict). Runs only the missing ones."""
    rows = pd.read_csv(path).to_dict('records') if os.path.exists(path) else []
    # Reading a CSV can turn 10 into 10.0. Treat both as the same run.
    norm = lambda v: str(float(v)) if isinstance(v, (int, float, np.number)) else str(v)
    done = {tuple(norm(r[k]) for k in keys) for r in rows}
    for key, job in jobs:
        if tuple(norm(v) for v in key) in done:
            continue
        t = time.time()
        rows.append({**dict(zip(keys, key)), **job()})
        pd.DataFrame(rows).to_csv(path, index=False)
        print(dict(zip(keys, key)), 'recall', rows[-1].get('victim_recall'), f'({time.time() - t:.0f}s)')
    return pd.DataFrame(rows)


# Run the receiver on all the decoded photos and keep the totals.
def evaluate(ctx, encoder, budgets):
    out, sizes, _ = streaming.run_stream(ctx.model, ctx.items, encoder, ctx.victims, budgets=budgets)
    return out


# Measure recall before adding any extra JPEG compression.
def exp_ceiling(ctx):
    path = f'{ctx.out}/clean_recall_streaming_set.csv'
    return resume(path, ['set'], [((f'streaming{len(ctx.items)}',),
                  lambda: metrics.evaluate_clean(ctx.model, ctx.items, ctx.victims))])


# Use the same ten bandwidth traces for every method.
def exp_traces(ctx, seeds=range(10), methods=('ABR', 'ABR+scale', 'ROI-v1', 'ROI-v2')):
    jobs = [((s, m), lambda s=s, m=m: evaluate(ctx, ctx.encoder(m, ctx.budgets(s)), ctx.budgets(s)))
            for s in seeds for m in methods]
    return resume(f'{ctx.out}/s3_traces.csv', ['seed', 'method'], jobs)


# Hold the byte cap steady across a run, then try another cap.
def exp_sweep(ctx, methods=('ABR', 'ABR+scale', 'ROI-v1', 'ROI-v2')):
    def job(f, m):
        b = np.full(len(ctx.items), f * ctx.ref)
        return evaluate(ctx, ctx.encoder(m, b), b)
    jobs = [((f, m), lambda f=f, m=m: job(f, m)) for f in FRACTIONS for m in methods]
    return resume(f'{ctx.out}/s3_budget_sweep.csv', ['fraction', 'method'], jobs)


def exp_network(ctx, seeds=range(3), rates=(0, .01, .05, .10), models=('bernoulli', 'gilbert'),
                methods=('ABR', 'ABR+scale', 'ROI-v2', 'ROI-v2+UEP')):
    """One pass over the frames per (seed, method); all loss conditions are simulated together."""
    path = f'{ctx.out}/s3_network.csv'
    rows = pd.read_csv(path).to_dict('records') if os.path.exists(path) else []
    done = {(r['seed'], r['method']) for r in rows}
    conds = [(0, 'none')] + [(r, m) for r in rates if r > 0 for m in models]
    for s in seeds:
        budgets = ctx.budgets(s)
        for name in methods:
            if (s, name) in done:
                continue
            t0 = time.time()
            enc = ctx.encoder(name, budgets)
            links = [netsim.Link(r, m, 1000 + s) for r, m in conds]
            stats = [dict(tp=0, fn=0, fp=0, miss=0, delays=[], kb=[]) for _ in conds]
            for i, (ip, lp) in enumerate(ctx.items):
                img = cv2.imread(ip)
                H, W = img.shape[:2]
                gt = metrics.read_gt_boxes(lp, W, H, ctx.victims)
                dec, nbytes, info = enc(i, img)
                if name == 'ABR':                        # Stage 2 ABR has no layer info
                    info = {'bg': (dec, nbytes), 'roi': None}
                intact = None                            # detections on the undamaged frame
                for link, st in zip(links, stats):
                    got, delay, damaged = link.send(i, info, budgets[i])
                    # A late frame has no predictions. Its labels still count as misses.
                    if got is None:
                        pred, st['miss'] = [], st['miss'] + 1
                    elif damaged:
                        pred = metrics.detect(ctx.model, got, 0.25, 960, ctx.victims)
                    else:
                        # All links with a complete image can share this one scan.
                        if intact is None:
                            intact = metrics.detect(ctx.model, got, 0.25, 960, ctx.victims)
                        pred = intact
                    a, b, c = metrics.match_boxes(gt, pred)
                    st['tp'] += a; st['fn'] += b; st['fp'] += c
                    st['kb'].append(nbytes / 1000)
                    if delay is not None:
                        st['delays'].append(delay)
            for (r, m), st in zip(conds, stats):
                rows.append(dict(seed=s, method=name, loss_rate=r, loss_model=m,
                                 **metrics.summarize(st['tp'], st['fn'], st['fp']),
                                 mean_kb_per_frame=round(float(np.mean(st['kb'])), 1),
                                 mean_delay_ms=round(1000 * float(np.mean(st['delays'] or [np.nan])), 1),
                                 deadline_miss_pct=round(100 * st['miss'] / len(ctx.items), 1)))
            pd.DataFrame(rows).to_csv(path, index=False)
            print('network', s, name, f'({time.time() - t0:.0f}s)')
    return pd.DataFrame(rows)


def exp_scout(ctx, scouts, fraction=0.5, cpu_frames=20):
    """scouts = {'yolov8s': model, 'yolov8n': model}. CPU time is a proxy for onboard compute."""
    def job(name, m):
        b = np.full(len(ctx.items), fraction * ctx.ref)
        out = evaluate(ctx, ctx.encoder('ROI-v2', b, scout=m, key=name), b)
        imgs = [cv2.imread(p) for p, _ in ctx.items[:cpu_frames]]
        m.predict(imgs[0], imgsz=960, device='cpu', verbose=False)          # warm-up
        t = time.time()
        for im in imgs:
            m.predict(im, imgsz=960, conf=0.10, device='cpu', verbose=False)
        out['scout_cpu_ms'] = round(1000 * (time.time() - t) / len(imgs), 1)
        return out
    jobs = [((n,), lambda n=n, m=m: job(n, m)) for n, m in scouts.items()]
    res = resume(f'{ctx.out}/s3_scout.csv', ['scout'], jobs)
    for m in scouts.values():                    # Ultralytics stays on CPU after device='cpu'
        m.predictor = None
    return res


def exp_ablation(ctx, fraction=0.35):
    """Change one setting at a time (default: tile 64, margin 48, conf 0.10)."""
    b = np.full(len(ctx.items), fraction * ctx.ref)
    settings = [('tile', v) for v in (32, 64, 128)] + [('margin', v) for v in (0, 24, 48, 96)] + \
               [('conf', v) for v in (0.05, 0.10, 0.25)]
    jobs = [((p, v), lambda p=p, v=v: evaluate(ctx, ctx.encoder('ROI-v2', b, **{p: v}), b)) for p, v in settings]
    return resume(f'{ctx.out}/s3_ablation.csv', ['setting', 'value'], jobs)


def summary_table(ctx):
    """Mean and 95% confidence interval over the traces."""
    d = pd.read_csv(f'{ctx.out}/s3_traces.csv')
    t975 = {2: 12.71, 3: 4.30, 5: 2.78, 10: 2.26}
    rows = []
    for m, g in d.groupby('method', sort=False):
        row = {'method': m, 'n_traces': len(g)}
        for c in ['victim_recall', 'victim_precision', 'mean_kb_per_frame', 'frames_over_budget']:
            row[c] = round(g[c].mean(), 3)
            row[c + '_ci95'] = round(t975.get(len(g), 1.96) * g[c].std() / np.sqrt(len(g)), 3)
        rows.append(row)
    out = pd.DataFrame(rows)
    out.to_csv(f'{ctx.out}/s3_summary.csv', index=False)
    return out


# Redraw the four plots from finished CSVs. No detector runs here.
def figures(ctx):
    def save(name):
        plt.tight_layout(); plt.savefig(f'{ctx.out}/{name}', dpi=200); plt.close()

    t = pd.read_csv(f'{ctx.out}/s3_summary.csv')
    fig, ax = plt.subplots(1, 2, figsize=(10, 4))
    ax[0].bar(t.method, t.victim_recall, yerr=t.victim_recall_ci95, capsize=4)
    ax[0].set_ylabel('Victim recall'); ax[0].set_title('Mean over traces (95% CI)')
    ax[1].bar(t.method, t.frames_over_budget, yerr=t.frames_over_budget_ci95, capsize=4)
    ax[1].set_ylabel('Frames over budget')
    save('fig_s3_traces.png')

    d = pd.read_csv(f'{ctx.out}/s3_budget_sweep.csv')
    plt.figure(figsize=(6, 4))
    for m, g in d.groupby('method', sort=False):
        plt.plot(g.mean_kb_per_frame, g.victim_recall, 'o-', label=m)
    plt.xlabel('Mean KB per frame'); plt.ylabel('Victim recall'); plt.legend()
    save('fig_s3_recall_vs_kb.png')

    d = pd.read_csv(f'{ctx.out}/s3_network.csv')
    fig, ax = plt.subplots(1, 3, figsize=(15, 4))
    for model, a in zip(['bernoulli', 'gilbert'], ax):
        sub = d[d.loss_model.isin(['none', model])]
        for m, g in sub.groupby('method', sort=False):
            v = g.groupby('loss_rate').victim_recall.mean()
            a.plot(v.index * 100, v.values, 'o-', label=m)
        a.set_title(f'{model} loss'); a.set_xlabel('Packet loss (%)'); a.set_ylabel('Victim recall'); a.legend()
    v = d[d.loss_rate == 0].groupby('method', sort=False)[['mean_delay_ms', 'deadline_miss_pct']].mean()
    ax[2].bar(v.index, v.mean_delay_ms); ax[2].set_ylabel('Mean frame delay (ms)')
    for k, miss in enumerate(v.deadline_miss_pct):
        ax[2].text(k, v.mean_delay_ms.iloc[k], f'{miss:.0f}% late', ha='center', va='bottom')
    ax[2].tick_params(axis='x', rotation=20)
    save('fig_s3_network.png')

    d = pd.read_csv(f'{ctx.out}/s3_ablation.csv')
    fig, ax = plt.subplots(1, 3, figsize=(12, 3.5))
    for (name, g), a in zip(d.groupby('setting', sort=False), ax):
        a.plot(g.value, g.victim_recall, 'o-'); a.set_xlabel(name); a.set_ylabel('Victim recall')
    save('fig_s3_ablation.png')
