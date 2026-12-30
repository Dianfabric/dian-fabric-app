// colour-similarity matrices for the offline texture experiments: node --experimental-strip-types scripts/exp/tex-color.ts <workDir> <queries.json> <gallery.json> <out>
// queries: [{key, orig}] — float32 [M × Q × G]: 0 = current site score (photo vs gallery), 1..5 = variants (photo vs gallery), 6 = truth
// truth compares the ORIGINAL catalogue colour with the gallery, lightness counted at 1/2 (kL = 2): ≥ 0.6 ⇔ mean ΔE ≤ 8 → "same colour to the eye"
import fs from "node:fs";
import { photoColorSimilarity, type ColorSignature, type LabCluster } from "../../src/lib/color-lab.ts";
const [dir, qf, gf, out] = process.argv.slice(2);
const sig = new Map<string, ColorSignature>(fs.readFileSync(dir + "/feats.jsonl", "utf8").trim().split("\n").map((l) => { const r = JSON.parse(l); return [r.key, r.color]; }));
const Q: { key: string; orig: string }[] = JSON.parse(fs.readFileSync(qf, "utf8")), G: string[] = JSON.parse(fs.readFileSync(gf, "utf8"));
export function sim(q: LabCluster[], f: LabCluster[], kL: number, max: number, neutral = true): number {
  const P: [number, number, number][] = [];
  q.forEach((a, i) => f.forEach((b, j) => {
    const C1 = Math.hypot(a.lab[1], a.lab[2]), C2 = Math.hypot(b.lab[1], b.lab[2]), dL = (a.lab[0] - b.lab[0]) / kL, dC = C1 - C2;
    const dH2 = Math.max(0, (a.lab[1] - b.lab[1]) ** 2 + (a.lab[2] - b.lab[2]) ** 2 - dC * dC);
    let s = Math.max(0, 1 - Math.sqrt(dL * dL + (dC / (1 + 0.045 * C1)) ** 2 + dH2 / (1 + 0.015 * C1) ** 2) / max);
    if (neutral && ((C1 > 8 && C2 < 5) || (C1 < 5 && C2 > 8))) s *= 0.5;
    P.push([s, i, j]);
  }));
  P.sort((x, y) => y[0] - x[0]);
  const l = q.map((a) => a.pct), r = f.map((b) => b.pct); let t = 0; // transport the shares greedily, best pairs first
  for (const [s, i, j] of P) { const m = Math.min(l[i], r[j]); if (m > 0) { t += s * m / 100; l[i] -= m; r[j] -= m; } }
  return t;
}
const gs = G.map((g) => sig.get(g)!), M = 7, A = new Float32Array(M * Q.length * G.length);
Q.forEach((q, i) => { const s = sig.get(q.key)!, o = sig.get(q.orig)!; gs.forEach((g, j) => {
  const v = [photoColorSimilarity(s, g), sim(s.raw, g.raw, 4, 20), sim(s.raw, g.raw, 2, 20), sim(s.raw, g.raw, 2, 30, false), sim(s.raw, g.raw, 3, 30, false), sim(s.raw, g.raw, 1.5, 30, false), sim(o.raw, g.raw, 2, 20)];
  v.forEach((x, m) => { A[(m * Q.length + i) * G.length + j] = x; });
}); });
fs.writeFileSync(out, Buffer.from(A.buffer));
