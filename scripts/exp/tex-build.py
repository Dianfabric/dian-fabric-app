"""Train the final head on every design and write data/texture-index.bin (layout: src/lib/texture-index.ts).
  TEX_WORK=… TEX_LABELS=…/confirmed-1629.json python scripts/exp/tex-build.py <builtAt ISO> [out]"""
import sys, uuid, struct, importlib
sys.path.insert(0, 'scripts/exp'); C = importlib.import_module('tex-common')
import json, numpy as np, torch
builtAt, out = sys.argv[1], (sys.argv[2:] or ['data/texture-index.bin'])[0]
cat = {f['id']: f['name'] for f in json.load(open(C.W + 'cat.json', encoding='utf8'))}
rows, F = C.load_feats(); db = [json.loads(l) for l in open(C.W + 'db.jsonl', encoding='utf8')]
for r in db: cat.setdefault(r['id'], r['name'])
keys = [r['key'] for r in rows]; X = C.inputs(F); col = [r['color']['raw'] for r in rows]; have = set(keys)
extra = [r for r in db if r['emb_v4'] and r['emb_v4_crop'] and r['id'] not in have]
X = np.concatenate([X, np.array([np.concatenate([json.loads(r['emb_v4']), json.loads(r['emb_v4_crop'])]) for r in extra], np.float32) / np.sqrt(2)])
keys += [r['id'] for r in extra]; col += [(r['color_sig'] or {}).get('raw') or [] for r in extra]
H, mu = C.train(X, [cat[k.replace('_a', '')] for k in keys])
g = [i for i, k in enumerate(keys) if not k.endswith('_a')]
with torch.no_grad(): Z = H.emb(torch.tensor(X[g]).float() - mu).numpy()
Q = np.clip(np.round(Z / np.abs(Z).max(1, keepdims=True) * 127), -127, 127).astype(np.int8)
h = json.dumps(dict(builtAt=builtAt, n=len(g), inDim=X.shape[1], dim=Z.shape[1], tags=len(C.TAGS), scale=float(H.sc))).encode()
f32 = lambda t: t.detach().numpy().astype('<f4').tobytes(); b = lambda v, lo, hi: int(max(lo, min(hi, round(v)))) & 255
with open(out, 'wb') as f:
    f.write(struct.pack('<I', len(h)) + h + f32(mu) + f32(H.lin.weight) + f32(H.cl.weight) + f32(H.cl.bias))
    for i in g: f.write(uuid.UUID(keys[i]).bytes)
    f.write(Q.tobytes())
    for i in g:
        c = [bytes([b(x['lab'][0] * 2, 0, 255), b(x['lab'][1], -128, 127), b(x['lab'][2], -128, 127), b(x['pct'], 1, 255)]) for x in col[i][:4]]
        f.write(b''.join(c).ljust(16, b'\0'))
print('designs', len({cat[keys[i]] for i in g}), 'fabrics', len(g), 'from DB vectors', len(extra), 'no colour', sum(not col[i] for i in g))
