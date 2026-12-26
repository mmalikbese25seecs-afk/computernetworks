"""Read just the tensor data and layer metadata of these two YOLOv8 checkpoints."""
import collections, io, pickle, zipfile, sys, json
from pathlib import Path
import numpy as np

# Look up the saved parts of a layer without running its forward pass.
class Layer:
    def __getattr__(self,k):
        for name in ['_modules','_parameters','_buffers']:
            if k in vars(self).get(name,{}):
                return vars(self)[name][k]
        raise AttributeError(k)

# Read the packed values from these checkpoints and restore their array shape.
def tensor(data, offset, shape, stride, *args):
    a = np.frombuffer(data[0], dtype=data[1], offset=offset*np.dtype(data[1]).itemsize)
    assert a.size == np.prod(shape)
    return a.reshape(shape).astype('float32')

# Read the layer names and array types used by the two project checkpoints.
class Reader(pickle.Unpickler):
    def find_class(self,m,name):
        if m.startswith(('ultralytics.nn.', 'torch.nn.modules.')):
            return type(name,(Layer,),{})
        return {
            ('torch','HalfStorage'):'float16', ('torch','FloatStorage'):'float32',
            ('torch','LongStorage'):'int64', ('torch','Size'):tuple,
            ('torch._utils','_rebuild_tensor_v2'):tensor,
            ('torch._utils','_rebuild_parameter'):lambda a,*_:a,
            ('collections','OrderedDict'):collections.OrderedDict,
            ('__builtin__','set'):set,
        }[m,name]
    def persistent_load(self,key):
        return self.archive.read(self.prefix+'data/'+str(key[2])),key[1]

# Open a trusted project checkpoint and return its saved model.
def read(file):
    with zipfile.ZipFile(file) as z:
        meta=next(n for n in z.namelist() if n.endswith('data.pkl'))
        reader=Reader(io.BytesIO(z.read(meta)))
        reader.archive=z
        reader.prefix=meta[:-8]
        return reader.load()['model']

if __name__=='__main__':
    m=read(sys.argv[1])
    print(m.names)
    for k,v in m.model._modules.items():
        print(k,type(v).__name__,v.f,list(v._modules), getattr(v,'stride',None))
    print(m.model._modules['22'].cv2._modules['0']._modules.keys())
    print(m.model._modules['22'].cv3._modules['0']._modules.keys())
    print(m.model._modules['0'].bn.eps)
