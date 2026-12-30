// mosaic (2×2 / 3×3) embeddings of the simulated photos, for the "current site" baseline: … tex-scales.ts <workDir> <q.json> <out.json> [part/parts]
import fs from "node:fs";
import { embedScales } from "../../src/lib/dino-server.ts";
const [dir, qf, out, part = "0/1"] = process.argv.slice(2); const [p, n] = part.split("/").map(Number);
const Q: { key: string }[] = JSON.parse(fs.readFileSync(qf, "utf8")).filter((_: unknown, i: number) => i % n === p); const o: Record<string, number[][]> = {};
const t0 = Date.now();
for (const q of Q) { const s = await embedScales(fs.readFileSync(`${dir}/aug/${q.key.replace(/[^\w.-]/g, "_")}.jpg`)); o[q.key] = s.flatMap((x) => [x.full.cls, x.crop.mean]).map((v) => v.map((z) => +z.toFixed(5))); }
fs.writeFileSync(out, JSON.stringify(o)); console.log(Q.length, ((Date.now() - t0) / Q.length).toFixed(0), "ms");
