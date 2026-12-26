"""
Run the experiments from the project folder. No notebook setup is needed.
Example: python src/run.py traces --data data/yolo
"""
import argparse
from pathlib import Path


def milestone(ctx, ex):
    """Stage 2. Compare the same frames at fixed quality and on three changing links."""
    import pandas as pd
    import numpy as np
    import streaming

    out = Path(ctx.out)
    rows = []
    for q in streaming.LADDER:
        enc = streaming.fixed_quality_encoder(q)
        r, _, _ = streaming.run_stream(ctx.model, ctx.items, enc, ctx.victims)
        rows.append(dict(r, method='Fixed JPEG', quality=q, kbps=round(r['mean_kb_per_frame'] * 8 * 2)))
    pd.DataFrame(rows).to_csv(out / 'baseline_fixed_quality.csv', index=False)

    # Feed both methods the same byte limits, in the same photo order.
    def compare(budgets, **setting):
        for method, label in [('ABR', 'ABR (baseline)'), ('ROI-v1', 'ROI (proposed)')]:
            r = ex.evaluate(ctx, ctx.encoder(method, budgets), budgets)
            yield dict(r, method=label, **setting)

    traces = pd.DataFrame([r for s in range(3) for r in compare(ctx.budgets(s), seed=s)])
    traces.to_csv(out / 'proposed_vs_abr_trace.csv', index=False)
    abr = traces[traces.method == 'ABR (baseline)'].copy()
    abr['method'] = 'ABR (content-blind)'
    abr.to_csv(out / 'baseline_abr_trace_results.csv', index=False)
    cols = ['victim_recall', 'victim_precision', 'mean_kb_per_frame', 'frames_over_budget']
    traces.groupby('method')[cols].mean().round(3).to_csv(out / 'milestone_comparison_table.csv')
    sweep = [r for f in ex.FRACTIONS for r in compare(np.full(len(ctx.items), f * ctx.ref), budget_fraction=f)]
    pd.DataFrame(sweep).to_csv(out / 'proposed_vs_abr_budget_sweep.csv', index=False)


# Choose a step, check its inputs and write new results under the selected output folder.
def main():
    steps = ['prepare', 'train', 'train-scout', 'clean', 'milestone', 'traces',
             'sweep', 'network', 'scout', 'ablation', 'figures', 'all']
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('step', choices=steps, help='all runs the evaluation with the saved weights')
    parser.add_argument('--raw', default='data/raw')
    parser.add_argument('--data', default='data/yolo')
    parser.add_argument('--out', default='runs/research')
    parser.add_argument('--frames', type=int, default=150)
    parser.add_argument('--model', default='models/baseline_best.pt')
    parser.add_argument('--scout', default='models/scout_yolov8n.pt')
    args = parser.parse_args()
    data, out = Path(args.data).resolve(), Path(args.out).resolve()
    if out == Path('results').resolve():
        parser.error('Choose a new output folder. results/ contains the submitted measurements.')
    if args.frames < 1:
        parser.error('Choose at least one frame.')
    if args.step == 'prepare':
        import data_utils
        print(data_utils.build_yolo_dataset(args.raw, data.as_posix(), seed=0))
        return
    if args.step == 'figures':
        from types import SimpleNamespace
        import experiments as ex
        ex.summary_table(SimpleNamespace(out=out))
        ex.figures(SimpleNamespace(out=out))
        return
    if not (data / 'data.yaml').exists():
        parser.error('Run prepare first or pass --data pointing to a YOLO dataset.')
    if args.step in ('train', 'train-scout'):
        import train_baseline
        model = 'yolov8n.pt' if args.step == 'train-scout' else 'yolov8s.pt'
        train_baseline.run(str(data / 'data.yaml'), str(out / args.step), model_name=model)
        return

    import experiments as ex
    import metrics
    from ultralytics import YOLO

    # Keep the frame list with the run. Otherwise a short test could be
    # mistaken for a completed 150-frame experiment when we resume.
    victims = metrics.victim_ids_from_yaml(data / 'data.yaml')
    items = metrics.frames_with_victims(metrics.list_items(data.as_posix()), victims, args.frames)
    if not items:
        parser.error('No labelled swimmer frames in the validation split.')
    out.mkdir(exist_ok=True, parents=True)
    record = out / 'inputs.txt'
    inputs = [str(Path(p).resolve()) for p in (args.model, args.scout)] + [ip for ip, _ in items]
    if record.exists() and record.read_text(encoding='utf8').splitlines() != inputs:
        parser.error('The frame list or model path changed. Use a different --out folder.')
    record.write_text('\n'.join(inputs), encoding='utf8')
    ctx = ex.Ctx(YOLO(args.model), data.as_posix(), out.as_posix(), args.frames)
    print('Using', len(items), 'frames. Writing to', out)
    if args.step in ('clean', 'all'):
        print(ex.exp_ceiling(ctx))
    if args.step in ('milestone', 'all'):
        milestone(ctx, ex)
    if args.step in ('traces', 'all'):
        ex.exp_traces(ctx)
        print(ex.summary_table(ctx))
    if args.step in ('sweep', 'all'):
        ex.exp_sweep(ctx)
    if args.step in ('network', 'all'):
        ex.exp_network(ctx)
    if args.step in ('scout', 'all'):
        ex.exp_scout(ctx, {'yolov8s': ctx.model, 'yolov8n': YOLO(args.scout)})
    if args.step in ('ablation', 'all'):
        ex.exp_ablation(ctx)
    if args.step == 'all':
        ex.figures(ctx)


if __name__ == '__main__':
    main()
