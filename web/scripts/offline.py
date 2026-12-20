"""Create a shareable local demo from a finished static export. No node_modules needed."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys

root=Path(__file__).resolve().parents[2]
target=Path(sys.argv[1]) if len(sys.argv)>1 else root/'runs/SeaLink-offline.zip'
target.parent.mkdir(parents=True,exist_ok=True)
include=['Start SeaLink.cmd','TRANSPORT.md','web/LICENSE','web/tests/serve.mjs',
         'web/api/signal.js','web/package.json','src/udp_lab.py','src/udp_demo.py',
         'results/transport/sample.frame','web/OFFLINE.txt']
for name in ['index.html','network/index.html','mission/index.html','source.zip',
             'runtime/ort-wasm-simd-threaded.wasm','models/receiver.onnx','models/scout.onnx']:
    assert (root/'web/out'/name).is_file(), 'Build the production export first'
with ZipFile(target,'w',compression=ZIP_DEFLATED,compresslevel=5) as archive:
    for name in include:
        archive.write(root/name,'SeaLink/'+('READ ME.txt' if name=='web/OFFLINE.txt' else name))
    for file in sorted((root/'web/out').rglob('*')):
        if file.is_file():
            archive.write(file,'SeaLink/'+file.relative_to(root).as_posix())
with ZipFile(target) as archive:
    assert archive.testzip() is None
    print(target,len(archive.filelist),'files verified')
