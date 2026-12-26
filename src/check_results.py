"""Check the saved tables against the individual photos and bandwidth traces."""
import csv
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

results = Path(__file__).resolve().parents[1] / 'results'


# Keep the header names so each check can use the right column.
def read(path):
    with path.open(encoding='utf8', newline='') as f:
        return list(csv.DictReader(f))


# Stop at the first bad row and show what went wrong.
def check(condition, message):
    if not condition:
        raise ValueError(message)


# Allow half a unit in the last printed decimal place for rounding.
def compare(row, key, expected, digits=0):
    if not math.isclose(float(row[key]), expected, abs_tol=0.500001 * 10**-digits if digits else 0):
        raise ValueError(f"{row['method']} {row.get('budget', '')} {key} = {row[key]}, expected {expected}")


# Rebuild the totals from the per-photo rows and check each method and cap.
def browser(folder, study, methods):
    name = study + '_val_fast'
    frames = defaultdict(dict)
    for row in read(folder / (name + '_frames.csv')):
        group = frames[row['method'], int(row['budget'])]
        photo = row['name']
        check(photo not in group, 'Duplicate photo in ' + str(row))
        group[photo] = {k: int(v) for k, v in row.items() if k not in ('method', 'name')}

    summary = read(folder / (name + '.csv'))
    expected = {('Clean', 0), ('Scout', 0)} | {(m, b) for m in methods for b in (10, 15, 25)}
    keys = {(r['method'], int(r['budget'])) for r in summary}
    check(keys == expected == set(frames) and len(summary) == len(keys), 'Check methods and budgets')
    clean = frames['Clean', 0]
    check(len(clean) == 40, 'Expected 40 validation photos')
    for row in summary:
        method, budget = row['method'], int(row['budget'])
        group = frames[method, budget]
        check(group.keys() == clean.keys(), 'Different photos in ' + method)
        for photo, f in group.items():
            ref = clean[photo]
            check(f['tp'] + f['fn'] == ref['tp'] + ref['fn'] and f['small'] == ref['small']
                  and f['source'] == ref['source'] and f['held'] == ref['held'], 'Label or input mismatch ' + photo)
            check(min(f.values()) >= 0 and f['smallTP'] <= min(f['tp'], f['small'])
                  and f['small'] - f['smallTP'] <= f['fn'], 'Bad counts for ' + photo)
            check(0 < f['bytes'] <= budget * 1000 if budget else f['bytes'] == ref['source'] > 0,
                  'Bad payload size for ' + photo)
            if method == 'ABR-fit':
                check(f['bytes'] <= frames['ROI-v3', budget][photo]['bytes'], 'Unmatched size for ' + photo)

        def total(key):
            return sum(f[key] for f in group.values())

        def delivered(key):
            # All the chunks need to arrive. Each has a 10% chance of being dropped.
            return sum(f[key] * .9**math.ceil(f['bytes'] / 12000) for f in group.values())

        for key in ('source', 'bytes', 'tp', 'fn', 'fp', 'held', 'small', 'smallTP'):
            compare(row, key, total(key))
        tp, fp, fn = total('tp'), total('fp'), total('fn')
        check(tp + fn == 196 and total('small') == 167, 'Unexpected validation split')
        mean = total('bytes') / len(group)
        compare(row, 'frames', len(group))
        compare(row, 'tiled', sum(f['tiles'] > 0 for f in group.values()))
        compare(row, 'meanKB', mean / 1000, 2)
        compare(row, 'savedPct', 100 * (1 - total('bytes') / total('source')), 2)
        compare(row, 'recall', 100 * tp / (tp + fn), 2)
        compare(row, 'precision', 100 * tp / max(1, tp + fp), 2)
        compare(row, 'f1', 200 * tp / (2 * tp + fp + fn), 2)
        compare(row, 'smallRecall', 100 * total('smallTP') / total('small'), 2)
        sent = sum(f['tp'] for f in group.values() if not f['held'])
        compare(row, 'gatedRecall', 100 * sent / (tp + fn), 2)
        compare(row, 'meanLinkMs', 250 + 8 * mean / 500, 1)
        compare(row, 'recallAt10Loss', 100 * delivered('tp') / (tp + fn), 2)
        compare(row, 'smallAt10Loss', 100 * delivered('smallTP') / total('small'), 2)
        if method in ('ROI-v3', 'Fixed', 'ABR-fit', 'ABR-full'):
            print(f"{budget:2} KB  {method:9} {mean/1000:5.2f} KB/frame   {total('smallTP')}/167 small swimmers")
    print('Checked', len(methods) * 3 * len(clean), 'compressed frames in', name)
    return {k: v for k, v in frames.items() if k[0] in ('Clean', 'Scout', 'ROI-v3')}


# Check the mean and 95% interval from the ten link seeds per method.
def traces():
    rows = read(results / 's3_traces.csv')
    summary = read(results / 's3_summary.csv')
    check({s['method'] for s in summary} == {'ABR', 'ABR+scale', 'ROI-v1', 'ROI-v2'}
          and len(summary) == 4 and len(rows) == 40, 'Missing Stage 3 results')
    for row in summary:
        group = [r for r in rows if r['method'] == row['method']]
        check(len(group) == 10 and len({r['seed'] for r in group}) == 10, 'Check trace seeds')
        compare(row, 'n_traces', len(group))
        for key in ('victim_recall', 'victim_precision', 'mean_kb_per_frame', 'frames_over_budget'):
            values = [float(r[key]) for r in group]
            compare(row, key, statistics.mean(values), 3)
            compare(row, key + '_ci95', 2.26 * statistics.stdev(values) / math.sqrt(len(values)), 3)


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else results
    first = browser(folder, 'proposal', ['ROI-v3', 'ABR-fit', 'ABR', 'ROI-v2'])
    second = browser(folder, 'margin', ['ROI-v3', 'Fixed', 'ABR-full'])
    check(first == second, 'Different inputs or ROI-v3 output between runs')
    traces()
    print('PASS. Browser tables, byte limits and Stage 3 trace summary agree.')
