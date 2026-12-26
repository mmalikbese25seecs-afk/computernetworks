"""Offline alternative to export.py for these two fixed YOLOv8 networks.
Requires Python + numpy and Node with onnx-proto. No training or network access.
"""
from weights import read
import base64, json, subprocess
from pathlib import Path
import numpy as np

# Store the array once in the graph and return the name used to refer to it.
def constant(values, dtype='float32'):
    a=np.array(values,dtype=dtype)
    name='weight'+str(len(tensors))
    tensors.append(dict(name=name,dims=list(a.shape),dataType={'float32':1,'float16':10,'int64':7}[dtype],
                        rawData=base64.b64encode(a.tobytes()).decode()))
    return name

# Add one ONNX operation and return its output names for the next layer.
def node(op,*inputs,outputs=1,**attrs):
    names=['n'+str(len(nodes))+'_'+str(i) for i in range(outputs)]
    properties=[]
    for name,v in attrs.items():
        field,t=('s',3) if isinstance(v,str) else ('i',2) if isinstance(v,int) else ('ints',7)
        if t==3: v=base64.b64encode(v.encode()).decode()
        properties.append(dict(name=name,type=t,**{field:v}))
    nodes.append(dict(opType=op,input=list(inputs),output=names.copy(),attribute=properties))
    return names[0] if outputs==1 else names

# Join feature maps, usually along the channel axis.
def cat(*xs,axis=1):
    return node('Concat',*xs,axis=axis)

# Fold the saved batch normalization values into the convolution when present.
def conv(layer,x,bn=None):
    weights=layer.weight
    bias=layer.bias
    # The checkpoint already stores FP16 kernels. Preserve them for download.
    # Constant folding expands these once on load for full-precision inference.
    assert np.array_equal(weights,weights.astype('float16').astype('float32'))
    kernel=node('Cast',constant(weights,'float16'),to=1)
    if bn is not None:
        scale=bn.weight/np.sqrt(bn.running_var+bn.eps)
        kernel=node('Mul',kernel,constant(scale[:,None,None,None]))
        bias=bn.bias-bn.running_mean*scale
    return node('Conv',x,kernel,constant(bias),strides=list(layer.stride),
                pads=list(layer.padding)*2,group=layer.groups)

# Pass the desired dimensions to ONNX as a list of integers.
def reshape(x,*shape):
    return node('Reshape',x,constant(shape,'int64'))

# Turn the three feature map sizes into box coordinates and five class scores.
def detect(layer,features):
    boxes,classes,grids,steps=[],[],[],[]
    for i,(x,step) in enumerate(zip(features,layer.stride)):
        boxes.append(reshape(apply(layer.cv2._modules[str(i)],x),1,4,16,-1))
        classes.append(reshape(apply(layer.cv3._modules[str(i)],x),1,5,-1))
        side=int(640/step)
        y,x=np.indices((side,side))
        grids.append(np.stack([x,y]).reshape(1,2,-1)+.5)
        steps.extend([step]*(side*side))
    # Four distributions give distances from each grid point to box edges.
    prob=node('Softmax',cat(*boxes,axis=3),axis=2)
    bins=constant(np.arange(16).reshape(1,1,16,1))
    distances=node('ReduceSum',node('Mul',prob,bins),constant([2],'int64'),keepdims=0)
    lt,rb=node('Split',distances,axis=1,outputs=2)
    grid=constant(np.concatenate(grids,axis=2))
    lo=node('Sub',grid,lt)
    hi=node('Add',grid,rb)
    center=node('Mul',node('Add',lo,hi),constant([.5]))
    xywh=node('Mul',cat(center,node('Sub',hi,lo)),constant(steps))
    return cat(xywh,node('Sigmoid',cat(*classes,axis=2)))

# Translate one layer of these two YOLO models into ONNX operations.
def apply(m,x):
    kind=type(m).__name__
    if kind=='Conv':
        y=conv(m.conv,x,m.bn)
        assert type(m.act).__name__=='SiLU'
        return node('Mul',y,node('Sigmoid',y))
    if kind=='Conv2d': return conv(m,x)
    if kind=='Sequential':
        for layer in m._modules.values(): x=apply(layer,x)
        return x
    if kind=='C2f':
        parts=node('Split',apply(m.cv1,x),axis=1,outputs=2)
        for block in m.m._modules.values():
            z=apply(block.cv2,apply(block.cv1,parts[-1]))
            parts.append(node('Add',parts[-1],z) if block.add else z)
        return apply(m.cv2,cat(*parts))
    if kind=='SPPF':
        parts=[apply(m.cv1,x)]
        for _ in range(3):
            parts.append(node('MaxPool',parts[-1],kernel_shape=[5,5],strides=[1,1],pads=[2]*4))
        return apply(m.cv2,cat(*parts))
    if kind=='Upsample':
        return node('Resize',x,'',constant([1,1,2,2]),mode='nearest',coordinate_transformation_mode='asymmetric',nearest_mode='floor')
    if kind=='Concat': return cat(*x)
    if kind=='Detect': return detect(m,x)
    raise ValueError(kind)

# Describe the name, shape and number type at each end of the graph.
def info(name,shape):
    return dict(name=name,type=dict(tensorType=dict(elemType=1,shape=dict(dim=[dict(dimValue=d) for d in shape]))))

if __name__=='__main__':
    target=Path('public/models')
    target.mkdir(parents=True,exist_ok=True)
    for name,checkpoint in [('scout','scout_yolov8n'),('receiver','baseline_best')]:
        model=read(f'../models/{checkpoint}.pt')
        assert model.names[0]=='swimmer' and len(model.names)==5
        nodes,tensors,outputs=[],[],[]
        for layer in model.model._modules.values():
            refs=layer.f
            source='images' if not outputs else outputs[refs] if isinstance(refs,int) else [outputs[i] for i in refs]
            outputs.append(apply(layer,source))
        graph=dict(name=name,node=nodes,initializer=tensors,input=[info('images',[1,3,640,640])],
                   output=[info(outputs[-1],[1,9,8400])])
        model=dict(irVersion=8,opsetImport=[dict(domain='',version=17)],graph=graph)
        js="""const {onnx}=require('onnx-proto'),fs=require('fs')
const model=onnx.ModelProto.fromObject(JSON.parse(fs.readFileSync(0,'utf8')))
const err=onnx.ModelProto.verify(model)
if(err) throw Error(err)
fs.writeFileSync(process.argv[1],onnx.ModelProto.encode(model).finish())"""
        subprocess.run(['node','-e',js,str(target/(name+'.onnx'))],input=json.dumps(model).encode(),check=True)
        print(name,len(nodes),'operations')
