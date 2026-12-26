// Confidence-ordered, one-to-one matching at IoU >= 0.50, as in src/metrics.py.
export function score(labels,predictions){
  const left=new Set(labels)
  for(const a of predictions.slice().sort((a,b)=>b.score-a.score)){
    let best,limit=.5
    for(const b of left){
      const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
      const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
      const iou=w*h/(a.w*a.h+b.w*b.h-w*h)
      if(iou>=limit){best=b;limit=iou}
    }
    // A second box on the same swimmer is a false alarm.
    if(best) left.delete(best)
  }
  const tp=labels.length-left.size
  const small=labels.filter(b=>b.small)
  return {tp,fn:left.size,fp:predictions.length-tp,small:small.length,smallTP:small.filter(b=>!left.has(b)).length}
}
