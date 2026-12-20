import { mkdirSync, copyFileSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { zipSync } from 'fflate'
import ts from 'typescript'

// The static Lab and the React WebRTC station share the exact same codec and worker.
mkdirSync('public/engine',{recursive:true})
for(const mod of ['codec','detect']){
  const source=readFileSync('core/'+mod+'.ts','utf8')
  writeFileSync('public/engine/'+mod+'.js',ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}))
}

for (const role of ['scout','receiver']) {
  if (statSync('public/models/'+role+'.onnx').size < 1000000) throw Error('Run scripts/export.py first')
}
mkdirSync('public/runtime',{recursive:true})
for (const file of ['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])
  copyFileSync('node_modules/onnxruntime-web/dist/'+file, 'public/runtime/'+file)

mkdirSync('public/research',{recursive:true})
for (const file of ['proposal_val_fast.csv','browser_val_fast.csv','browser_val_before.csv','browser_val_deep.csv',
    'demo_validation.csv','s3_summary.csv','fig_s3_traces.png','fig_s3_network.png','s3_budget_sweep.csv'])
  copyFileSync('../results/'+file, 'public/research/'+file)

const networkAssets=['timing.png','codec_comparison.png','adaptation.png','loss_curve.png',
  'live_summary.csv','codec_summary.csv','replay_summary.csv']
for(const file of networkAssets) copyFileSync('../results/network/'+file,'public/research/'+file)

const transportAssets=['transport','quality','preview','paired'].map(n=>n+'_summary.csv')
for(const file of transportAssets) copyFileSync('../results/transport/'+file,'public/research/'+file)

// Only include the demo's source files, never user photos, credentials or environments.
const files = {}
files['TRANSPORT.md']=readFileSync('../TRANSPORT.md')
files['Start SeaLink.cmd']=readFileSync('../Start SeaLink.cmd')
files['web/OFFLINE.txt']=readFileSync('OFFLINE.txt')
files['web/public/index.html']=readFileSync('public/index.html')
for (const name of ['inter.woff2','dm.ttf','bay.webp','drone.webp','bridge.webp','link.webp','sample.webp'])
  files['web/public/art/'+name]=readFileSync('public/art/'+name)
for (const dir of ['app','app/mission','app/network','api','core','scripts','public','tests']) {
  for (const name of readdirSync(dir)) {
    if (/\.(ts|tsx|css|py|mjs|js|svg)$/.test(name)) files['web/'+dir+'/'+name]=readFileSync(dir+'/'+name)
  }
}
for (const name of ['LICENSE','README.md','package.json','package-lock.json','tsconfig.json','next.config.mjs','vercel.json'])
  files['web/'+name]=readFileSync(name)
for (const name of ['roi_v2.py','metrics.py','streaming.py','demo_data.py','demo_tune.py','demo_eval.py','demo_calibrate.py','demo_report.py','extra_frames.py','network_report.py','transport_report.py','udp_lab.py','udp_demo.py','test_transport.py']) files['src/'+name]=readFileSync('../src/'+name)
for (const name of readdirSync('public/research')){
  files[(transportAssets.includes(name)?'results/transport/':networkAssets.includes(name)?'results/network/':'results/')+name]=readFileSync('public/research/'+name)
}
files['results/transport/sample.frame']=readFileSync('../results/transport/sample.frame')
writeFileSync('public/source.zip',zipSync(files))
