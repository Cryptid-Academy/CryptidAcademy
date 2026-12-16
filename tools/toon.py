import json,struct,sys,io,numpy as np
from PIL import Image, ImageFilter
src,name,out=sys.argv[1:4]
d=bytearray(open(src,'rb').read())
n=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+n])
bo=20+n+8  # BIN chunk data start
bv=j['bufferViews']
# --- toon texture: keep hue, quantise brightness into bands, lift saturation
img=[i for i in j['images'] if 'basecolor' in i['name'].lower()][0]
v=bv[img['bufferView']]
im=Image.open(io.BytesIO(bytes(d[bo+v.get('byteOffset',0):bo+v.get('byteOffset',0)+v['byteLength']]))).convert('RGB').resize((1024,1024),Image.LANCZOS)
h=np.array(im.convert('HSV')).astype(np.float32)
bands=np.array([0.38,0.62,0.82,1.0])
vv=h[...,2]/255
idx=np.clip((vv*len(bands)).astype(int),0,len(bands)-1)
h[...,2]=bands[idx]*255
h[...,1]=np.clip(h[...,1]*1.15,0,255)
Image.fromarray(h.astype(np.uint8),'HSV').convert('RGB').filter(ImageFilter.MedianFilter(3)).save(f'{out}/{name}_toon.jpg',quality=90)
# --- outline shell: same mesh pushed out along normals, triangle winding reversed (back faces only show)
T=float(sys.argv[4])
acc=j['accessors']
def view(a):
    a=acc[a]; b=bv[a['bufferView']]; return a,bo+b.get('byteOffset',0)+a.get('byteOffset',0),b.get('byteStride')
for m in j['meshes']:
    for p in m['primitives']:
        pa,po,ps=view(p['attributes']['POSITION']); na,no,ns=view(p['attributes']['NORMAL'])
        stp=ps or 12; stn=ns or 12
        for k in range(pa['count']):
            x=list(struct.unpack_from('<3f',d,po+k*stp)); nn=struct.unpack_from('<3f',d,no+k*stn)
            struct.pack_into('<3f',d,po+k*stp,*[x[i]+nn[i]*T for i in range(3)])
        ia,io_,_=view(p['indices']); fmt={5121:'B',5123:'H',5125:'I'}[ia['componentType']]; sz=struct.calcsize(fmt)
        for t in range(ia['count']//3):
            o=io_+t*3*sz; a,b,c=struct.unpack_from('<3'+fmt,d,o); struct.pack_into('<3'+fmt,d,o,a,c,b)
        # accessor bounds grow by T; widen so culling stays right
        pa['min']=[x-T for x in pa['min']]; pa['max']=[x+T for x in pa['max']]
# drop images (the outline is a flat unlit black override): shrink file by zeroing nothing, just remove refs
for k in ('textures','images','samplers'): j.pop(k,None)  # the outline is flat black: never decode the model's textures a second time
for m in j['materials']:
    for k in ('normalTexture','occlusionTexture','emissiveTexture'): m.pop(k,None)
    # black in the file itself: the runtime override can be dropped while loading, and a default material is white (KJ, 14 Dec)
    m['pbrMetallicRoughness']={'baseColorFactor':[0,0,0,1],'metallicFactor':0,'roughnessFactor':1}
    m['extensions']={'KHR_materials_unlit':{}}
j['extensionsUsed']=sorted(set(j.get('extensionsUsed',[]))|{'KHR_materials_unlit'})
js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*((4-len(js)%4)%4)
binch=bytes(d[20+n:])
open(f'{out}/{name}_outline.glb','wb').write(struct.pack('<4sII',b'glTF',2,12+8+len(js)+len(binch))+struct.pack('<I4s',len(js),b'JSON')+js+binch)
