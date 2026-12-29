/**
 * Golden-set evaluation without DB credentials: catalogue images are embedded locally (same pipeline as /api/embed)
 * and searched through a deployed /api/search-v4. Read-only; never calls /api/embed, so nothing is captured.
 * Raw candidates (s_cls / s_crop / s_color, top 300) are cached so that scoring variants can be compared offline.
 *
 *   DINO_DTYPE=fp32 DINO_CACHE_DIR=<hf-cache> node --experimental-strip-types scripts/exp/eval-prod-golden.ts <outDir> [baseUrl]
 */
import fs from "node:fs";
import { embedImage } from "../../src/lib/dino-server.ts";
import { imageSignature } from "../../src/lib/color-lab.ts";

const out = process.argv[2]; if (!out) throw new Error("outDir required");
const base = (process.argv[3] || "https://dian-fabric-app.vercel.app").replace(/\/$/, "");
fs.mkdirSync(out, { recursive: true });
type Label = { query: { id: string }; similar_ids: (string | null)[] };
const golden = JSON.parse(fs.readFileSync("scripts/golden-set.json", "utf8")).labels as Label[];
const queue = golden.filter((l) => l.similar_ids.some((x) => x && x !== "null")).map((l) => l.query.id).filter((id) => !fs.existsSync(`${out}/${id}.json`));
let failed = 0;
async function worker() {
  for (let id = queue.shift(); id; id = queue.shift()) {
    try {
      const meta = await (await fetch(`${base}/api/fabrics/${id}`)).json();
      const f = meta.fabric ?? meta;
      const img = Buffer.from(await (await fetch(f.image_url)).arrayBuffer());
      const [e, color] = await Promise.all([embedImage(img, ["full", "crop"]), imageSignature(img)]);
      const res = await fetch(`${base}/api/search-v4`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full: e.full, crop: e.crop, color, matchCount: 300, debug: true }) });
      if (!res.ok) throw new Error(`search ${res.status}`);
      const j = await res.json();
      fs.writeFileSync(`${out}/${id}.json`, JSON.stringify({ id, name: f.name, pattern_detail: f.pattern_detail, fabric_type: f.fabric_type, image_url: f.image_url, results: j.results }));
    } catch (err) { failed++; console.log("fail", id, String(err)); }
  }
}
await Promise.all([worker(), worker(), worker()]);
console.log("done", fs.readdirSync(out).length, "failed", failed);
