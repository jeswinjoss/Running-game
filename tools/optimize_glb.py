#!/usr/bin/env python3
"""
Shrinks a runner .glb without changing how it looks or animates (run once; the results live in public/models/).

  NORMAL      float32 x3  ->  int8   normalised   (KHR_mesh_quantization)
  TEXCOORD_0  float32 x2  ->  uint16 normalised   (only if every UV is inside 0..1)
  WEIGHTS_0   float32 x4  ->  uint8  normalised   (re-normalised so each vertex still sums to 1)
  textures    re-encoded as optimised progressive JPEG

usage: python3 tools/optimize_glb.py in.glb out.glb [jpeg_quality]
"""
import io, json, struct, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
Q = int(sys.argv[3]) if len(sys.argv) > 3 else 82

d = open(src, 'rb').read()
jl = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20 + jl])
bin_ = d[20 + jl + 8:]
bvs, accs = j['bufferViews'], j['accessors']

def view_bytes(i):
    bv = bvs[i]; o = bv.get('byteOffset', 0)
    return bin_[o:o + bv['byteLength']]

def read_acc(a):
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    bv = bvs[a['bufferView']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(bin_, dtype=np.float32, count=a['count'] * n, offset=o).reshape(a['count'], n)

new_view = {}       # bufferView index -> new bytes
convert = {}        # accessor index -> (new dtype tag)
for prim in (p for m in j['meshes'] for p in m['primitives']):
    at = prim['attributes']
    for name, idx in at.items():
        a = accs[idx]
        if a['componentType'] != 5126 or a.get('byteOffset', 0) != 0 or bvs[a['bufferView']].get('byteStride'): continue
        arr = read_acc(a)
        bi = a['bufferView']
        if name == 'NORMAL':
            q = np.zeros((a['count'], 4), np.int8)
            q[:, :3] = np.clip(np.round(arr * 127), -127, 127).astype(np.int8)
            new_view[bi] = (q.tobytes(), 4); a.update(componentType=5120, normalized=True)
        elif name == 'TEXCOORD_0' and arr.min() >= 0 and arr.max() <= 1:
            q = np.clip(np.round(arr * 65535), 0, 65535).astype(np.uint16)
            new_view[bi] = (q.tobytes(), 4); a.update(componentType=5123, normalized=True)
        elif name == 'WEIGHTS_0':
            w = np.clip(np.round(arr * 255), 0, 255).astype(np.int32)
            diff = 255 - w.sum(1)                                  # keep every vertex summing to exactly 1
            w[np.arange(len(w)), arr.argmax(1)] += diff
            new_view[bi] = (np.clip(w, 0, 255).astype(np.uint8).tobytes(), 4); a.update(componentType=5121, normalized=True)
        else: continue
        a.pop('min', None); a.pop('max', None)
        convert[idx] = name

# textures
for im in j.get('images', []):
    bi = im['bufferView']
    img = Image.open(io.BytesIO(view_bytes(bi))).convert('RGB')
    out = io.BytesIO(); img.save(out, 'JPEG', quality=Q, optimize=True, progressive=True, subsampling='4:2:0')
    if out.tell() < bvs[bi]['byteLength']: new_view[bi] = (out.getvalue(), None)

# rebuild the binary chunk
chunks, off = [], 0
for i, bv in enumerate(bvs):
    data = new_view[i][0] if i in new_view else view_bytes(i)
    pad = (-off) % 4
    if pad: chunks.append(b'\0' * pad); off += pad
    bv['byteOffset'] = off; bv['byteLength'] = len(data)
    if i in new_view and new_view[i][1]: bv['byteStride'] = new_view[i][1]
    elif 'byteStride' in bv and i in new_view: del bv['byteStride']
    chunks.append(data); off += len(data)
blob = b''.join(chunks); blob += b'\0' * ((-len(blob)) % 4)
j['buffers'][0]['byteLength'] = len(blob)
if convert: j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', []) + ['KHR_mesh_quantization']))
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
glb = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob
open(dst, 'wb').write(glb)
print(f'{src}: {len(d)/1e6:.2f} MB -> {dst}: {len(glb)/1e6:.2f} MB   converted: {sorted(set(convert.values()))}')
