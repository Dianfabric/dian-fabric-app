/**
 * Checks data/texture-index.bin with the site's own code (src/lib/texture-index.ts).
 *   node --experimental-strip-types scripts/exp/tex-check.ts <index.bin> [photoDir with *.emb.json] [out.json]
 * 1) golden set: catalogue photo → labelled look-alikes (R@15, P@5, MRR, R@1)  2) time per search  3) dumps rankings of real photos
 */
import fs from "node:fs";
import { parseTextureIndex, project, rankTexture, colorSimilarity } from "../../src/lib/texture-index.ts";
const [file, photos, out] = process.argv.slice(2);
let t = Date.now(); const ix = parseTextureIndex(fs.readFileSync(file)); console.log("load", Date.now() - t, "ms, fabrics", ix.n);
const pos = new Map(ix.ids.map((id, i) => [id, i]));
const golden = JSON.parse(fs.readFileSync("scripts/golden-set.json", "utf8")).labels as { query: { id: string }; similar_ids: (string | null)[] }[];
let n = 0, miss = 0, r15 = 0, p5 = 0, r1 = 0, mrr = 0; t = Date.now();
for (const g of golden) {
  const q = pos.get(g.query?.id), rel = new Set<string>(g.similar_ids.filter((x): x is string => !!x && x !== "null")); if (!rel.size) continue; if (q === undefined) { miss++; continue; }
  const z = ix.vec.slice(q * ix.dim, (q + 1) * ix.dim), p = ix.prob.slice(q * ix.tags, (q + 1) * ix.tags), c = ix.colors[q];
  const ids = rankTexture(ix, { z, p }, (x) => colorSimilarity(c, x), 101).map((h) => h.id).filter((id) => id !== g.query.id).slice(0, 100);
  const h = ids.map((id) => rel.has(id)); n++; r15 += h.slice(0, 15).filter(Boolean).length / rel.size; p5 += h.slice(0, 5).filter(Boolean).length / 5; r1 += +h[0]; const f = h.indexOf(true); mrr += f < 0 ? 0 : 1 / (f + 1);
}
console.log(`golden n=${n} (no vector: ${miss}) R@15 ${(100 * r15 / n).toFixed(1)} P@5 ${(100 * p5 / n).toFixed(1)} R@1 ${(100 * r1 / n).toFixed(1)} MRR ${(mrr / n).toFixed(3)} | ${((Date.now() - t) / n).toFixed(0)} ms per search`);
if (photos) { const o: Record<string, unknown> = {}; for (const f of fs.readdirSync(photos).filter((x) => x.endsWith(".emb.json"))) { const e = JSON.parse(fs.readFileSync(`${photos}/${f}`, "utf8")); o[f.replace(".emb.json", "")] = rankTexture(ix, project(ix, e.full.cls, e.crop.mean), (x) => colorSimilarity(e.color.raw, x), 100); } fs.writeFileSync(out, JSON.stringify(o)); }
