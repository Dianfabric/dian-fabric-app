/**
 * Offline feature extraction for the texture head (no DB, no API): catalogue images from the local folders plus
 * simulated phone photos of them. Same preprocessing as src/lib/dino-server.ts (cover 448 → HF processor → 224).
 *   DINO_CACHE_DIR=… node --experimental-strip-types scripts/exp/tex-embed.ts <workDir> <maxMinutes>
 * workDir holds jobs.json [{key,file,aug?}]; writes feats.bin (4×768 float32 per record) + feats.jsonl (key, colour signature).
 */
import fs from "node:fs";
import sharp from "sharp";
import { imageSignature } from "../../src/lib/color-lab.ts";
import { AutoModel, AutoProcessor, RawImage, env } from "@huggingface/transformers";

const dir = process.argv[2], maxMs = +(process.argv[3] || 120) * 60000;
env.allowLocalModels = false; env.cacheDir = process.env.DINO_CACHE_DIR!;
sharp.concurrency(1);
type Aug = { seed: number };
type Job = { key: string; file: string; aug?: Aug };
const jobs: Job[] = JSON.parse(fs.readFileSync(dir + "/jobs.json", "utf8"));
const done = new Set(fs.existsSync(dir + "/feats.jsonl") ? fs.readFileSync(dir + "/feats.jsonl", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).key) : []);
fs.mkdirSync(dir + "/aug", { recursive: true });
const todo = jobs.filter((j) => !done.has(j.key));
const processor = await AutoProcessor.from_pretrained("Xenova/dinov2-base");
const model = await AutoModel.from_pretrained("Xenova/dinov2-base", { dtype: "fp32", session_options: { intraOpNumThreads: 5 } });

/** Simulated phone photo: zoom (0.18–1 of the image) or a mirrored tiling (far away), rotation/shear, cast, shadow, blur, noise, jpeg. */
async function augment(buf: Buffer, seed: number): Promise<Buffer> {
  let s = (seed * 2654435761 + 12345) >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (a: number, b: number) => a + (b - a) * rnd();
  const S = 800;
  let sq = await sharp(buf).rotate().removeAlpha().resize(1600, 1600, { fit: "cover" }).toColourspace("srgb").jpeg({ quality: 95 }).toBuffer();
  if (rnd() < 0.25) { // seen from further away: mirrored 2×2 (seamless), then a crop of it
    const t = await sharp(sq).resize(800, 800).toBuffer(), fx = await sharp(t).flop().toBuffer(), fy = await sharp(t).flip().toBuffer(), fxy = await sharp(fx).flip().toBuffer();
    sq = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: "black" } }).composite([{ input: t, left: 0, top: 0 }, { input: fx, left: 800, top: 0 }, { input: fy, left: 0, top: 800 }, { input: fxy, left: 800, top: 800 }]).jpeg({ quality: 95 }).toBuffer();
  }
  const ang = (rnd() < 0.25 ? 90 : 0) + rr(-20, 20), a = ang * Math.PI / 180, sh = rr(-0.18, 0.18), sc = rr(0.8, 1.15);
  const { data: rot, info } = await sharp(sq).affine([[Math.cos(a), -Math.sin(a) + sh], [Math.sin(a) * sc, Math.cos(a) * sc]] as never, { background: "black" }).jpeg({ quality: 95 }).toBuffer({ resolveWithObject: true });
  // the largest safe centre square of the rotated 1600 square is ~0.62 of its side
  const safe = Math.floor(1600 * 0.62), frac = Math.exp(rr(Math.log(0.28), 0)), side = Math.floor(safe * frac);
  const l = Math.floor((info.width - side) / 2 + rr(-0.5, 0.5) * (safe - side)), t = Math.floor((info.height - side) / 2 + rr(-0.5, 0.5) * (safe - side));
  const b = rr(0.72, 1.18), cr = rr(0.9, 1.1), cb = rr(0.88, 1.12), con = rr(0.85, 1.15);
  let img = sharp(await sharp(rot).extract({ left: l, top: t, width: side, height: side }).resize(S, S).toBuffer()).linear([b * cr * con, b * con, b * cb * con], [128 * (1 - con), 128 * (1 - con), 128 * (1 - con)]);
  if (rnd() < 0.6) img = img.blur(rr(0.4, 2.0));
  const sa = rr(0.05, 0.4), g = Math.floor(rnd() * 4), [x1, y1, x2, y2] = [[0, 0, 1, 1], [1, 0, 0, 1], [0, 0, 1, 0], [0, 0, 0, 1]][g];
  const svg = `<svg width="${S}" height="${S}"><defs><linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="#000" stop-opacity="${sa}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  return sharp(await img.jpeg({ quality: 95 }).toBuffer()).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: Math.round(rr(55, 88)) }).toBuffer();
}

async function prep(j: Job) {
  let buf: Buffer = fs.readFileSync(j.file);
  if (j.aug) { buf = await augment(buf, j.aug.seed); fs.writeFileSync(`${dir}/aug/${j.key.replace(/[^\w.-]/g, "_")}.jpg`, buf); }
  const m = await sharp(buf).metadata(), sw = (m.orientation ?? 1) >= 5, w = (sw ? m.height : m.width)!, h = (sw ? m.width : m.height)!;
  const cw = Math.floor(w * 0.5), ch = Math.floor(h * 0.5);
  const views = [sharp(buf).rotate(), sharp(buf).rotate().extract({ left: Math.floor((w - cw) / 2), top: Math.floor((h - ch) / 2), width: cw, height: ch })];
  const raws = await Promise.all(views.map(async (v) => { const { data, info } = await v.removeAlpha().toColourspace("srgb").resize(448, 448, { fit: "cover" }).raw().toBuffer({ resolveWithObject: true }); return new RawImage(new Uint8ClampedArray(data), info.width, info.height, info.channels as 3); }));
  return { key: j.key, raws, color: await imageSignature(buf) };
}
const l2 = (v: Float32Array) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n); for (let i = 0; i < v.length; i++) v[i] /= n; return v; };
const t0 = Date.now(); let n = 0, bad = 0;
const fb = fs.openSync(dir + "/feats.bin", "a"), fj = fs.openSync(dir + "/feats.jsonl", "a");
const B = 4; const next = (i: number) => Promise.all(todo.slice(i, i + B).map((j) => prep(j).catch((e) => { bad++; console.log("skip", j.key, String(e.message).slice(0, 80)); return null; })));
let ahead = next(0);
for (let i = 0; i < todo.length && Date.now() - t0 < maxMs; i += B) {
  const items = (await ahead).filter((x) => x !== null); ahead = next(i + B);
  if (!items.length) continue;
  const out = await model(await processor(items.flatMap((x) => x.raws)));
  const d = out.last_hidden_state.data as Float32Array, [, seq, D] = out.last_hidden_state.dims;
  items.forEach((it, k) => {
    const rec = new Float32Array(4 * D);
    for (let v = 0; v < 2; v++) {
      const o = (k * 2 + v) * seq * D; rec.set(l2(d.slice(o, o + D)), v * 2 * D);
      const m = new Float32Array(D); for (let t = 1; t < seq; t++) for (let c = 0; c < D; c++) m[c] += d[o + t * D + c];
      rec.set(l2(m), (v * 2 + 1) * D);
    }
    fs.writeSync(fb, Buffer.from(rec.buffer)); fs.writeSync(fj, JSON.stringify({ key: it.key, color: it.color }) + "\n"); n++;
  });
  if ((i / B) % 100 === 0) console.log(n, "/", todo.length, ((Date.now() - t0) / n).toFixed(0), "ms each", "bad", bad);
}
console.log("done", n, bad, ((Date.now() - t0) / 60000).toFixed(1), "min");
