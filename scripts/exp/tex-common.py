"""Shared pieces of the texture-index experiments (see results-texture.md).
Set TEX_WORK to the work folder: cat.json (catalogue rows), jobs.json / feats.bin / feats.jsonl (tex-embed.ts), db.jsonl (rows
read from the database with emb_v4, emb_v4_crop, color_sig), and TEX_LABELS to confirmed-1629.json."""
import os, json, collections, zlib
import numpy as np, torch, torch.nn.functional as nF
W = os.environ['TEX_WORK'].rstrip('/') + '/'
CONF = {x['name']: x for x in json.load(open(os.environ['TEX_LABELS'], encoding='utf8'))}
TAGS = ['무지','추상','큰패턴','기하학','부클','스트라이프','헤링본','체크','자연','식물','동물','하운드투스','다마스크','인조가죽','벨벳','시어']

class Head(torch.nn.Module):
    """1536 (full CLS + crop patch mean) → 128, plus 16 pattern / material outputs."""
    def __init__(s, d=1536, o=128, drop=.2):
        super().__init__(); s.lin = torch.nn.Linear(d, o, bias=False); s.cl = torch.nn.Linear(o, len(TAGS)); s.drop = torch.nn.Dropout(drop); s.sc = torch.nn.Parameter(torch.tensor(8.))
    def emb(s, x): return nF.normalize(s.lin(s.drop(x)), dim=1)

def train(X, names, dim=128, ep=14, tau=.15, wcls=3., seed=0, lr=2e-3):
    """Supervised contrastive loss (colourways + simulated photos of one design attract) + pattern / material labels."""
    torch.manual_seed(seed); rng = np.random.default_rng(seed); X = torch.tensor(X).float(); mu = X.mean(0, keepdim=True)
    by = collections.defaultdict(list)
    for i, n in enumerate(names): by[n].append(i)
    ds = sorted(by); K = torch.tensor([n in CONF for n in names])
    Y = torch.tensor(np.array([[t in CONF[n]['pattern'] or t == CONF[n]['type'] for t in TAGS] if n in CONF else [0]*len(TAGS) for n in names], np.float32))
    pw = ((1 - Y[K]).sum(0) / Y[K].sum(0).clamp(min=1)).clamp(max=8); H = Head(X.shape[1], dim)
    _, S, V = torch.linalg.svd((X - mu)[torch.randperm(len(X))[:4000]], full_matrices=False)
    H.lin.weight.data = V[:dim] * (1 / (S[:dim, None] / S[0]).clamp(min=.15)) ** .5
    P, m = min(160, len(ds)), 4; steps = max(1, len(ds) // P) * 3
    opt = torch.optim.AdamW(H.parameters(), lr=lr, weight_decay=1e-2); sch = torch.optim.lr_scheduler.OneCycleLR(opt, lr * 3, total_steps=ep * steps)
    for _ in range(ep * steps):
        b, l = [], []
        for j, d in enumerate(rng.choice(ds, P, replace=False)):
            pick = rng.choice(by[d], min(m, len(by[d])), replace=False); b += list(pick); l += [j] * len(pick)
        b, l = torch.tensor(b), torch.tensor(l); z = H.emb(X[b] - mu); eye = torch.eye(len(b), dtype=torch.bool)
        s = (z @ z.T / tau).masked_fill(eye, -1e4); lp = s - torch.logsumexp(s, 1, keepdim=True); pos = (l[:, None] == l[None]) & ~eye; ok = pos.any(1); k = K[b]
        loss = (-(lp * pos).sum(1)[ok] / pos.sum(1)[ok]).mean() + wcls * nF.binary_cross_entropy_with_logits(H.cl(z[k] * H.sc), Y[b][k], pos_weight=pw)
        opt.zero_grad(); loss.backward(); opt.step(); sch.step()
    H.eval(); return H, mu

def inputs(F): return F[:, [0, 3]].reshape(len(F), -1) / np.sqrt(2)
def load_feats():
    rows = [json.loads(l) for l in open(W + 'feats.jsonl', encoding='utf8')]
    F = np.memmap(W + 'feats.bin', np.float32, 'r'); n = min(len(rows), len(F) // 3072)
    return rows[:n], np.array(F[:n * 3072]).reshape(n, 4, 768)
