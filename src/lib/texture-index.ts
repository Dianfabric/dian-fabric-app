/**
 * Texture index — similarity ranking trained on our own fabric photos (2026-12, no external AI, no DB change).
 *
 * A linear head turns the DINOv2 vectors that /api/embed already computes (full-image CLS + centre-crop patch mean, the
 * same pair as emb_v4 / emb_v4_crop) into a 128-d vector in which colourways of one design and simulated phone photos of
 * it are close, plus 16 pattern / material probabilities. The whole catalogue (vector + LAB colour clusters) sits in one
 * small file, so ranking is a loop in memory instead of several pgvector scans.
 *
 * File: data/texture-index.bin, built by scripts/exp/tex-build.py. Rebuild after bulk registrations or changed photos;
 * rows created later are projected on the fly from their DB vectors (see addRows).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { LabCluster } from "./color-lab.ts";

type Header = { builtAt: string; n: number; inDim: number; dim: number; tags: number; scale: number };
export type TextureIndex = Header & {
  mu: Float32Array; proj: Float32Array; cls: Float32Array; bias: Float32Array;
  ids: string[]; vec: Float32Array; prob: Float32Array; colors: LabCluster[][];
};

/** Weights tuned on 350 simulated photos of designs the head had not seen; checked on 350 others (scripts/exp/results-texture.md). */
export const TEXTURE_WEIGHTS = { texture: 0.35, pattern: 0.3, color: 0.5 };
const TOTAL = TEXTURE_WEIGHTS.texture + TEXTURE_WEIGHTS.pattern + TEXTURE_WEIGHTS.color;
const COLORS = 4;

const normalize = (v: Float32Array): Float32Array => {
  let s = 0;
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  return v.map((x) => x / s);
};

function probabilities(ix: Pick<TextureIndex, "tags" | "dim" | "scale" | "cls" | "bias">, z: Float32Array): Float32Array {
  const p = new Float32Array(ix.tags);
  for (let t = 0; t < ix.tags; t++) {
    let s = ix.bias[t];
    for (let k = 0; k < ix.dim; k++) s += ix.cls[t * ix.dim + k] * z[k] * ix.scale;
    p[t] = 1 / (1 + Math.exp(-s));
  }
  return normalize(p);
}

export function project(ix: TextureIndex, cls: ArrayLike<number>, cropMean: ArrayLike<number>): { z: Float32Array; p: Float32Array } {
  const half = ix.inDim / 2, x = new Float32Array(ix.inDim), z = new Float32Array(ix.dim);
  for (let i = 0; i < half; i++) {
    x[i] = cls[i] * Math.SQRT1_2 - ix.mu[i];
    x[half + i] = cropMean[i] * Math.SQRT1_2 - ix.mu[half + i];
  }
  for (let k = 0; k < ix.dim; k++) { let s = 0; for (let i = 0; i < ix.inDim; i++) s += ix.proj[k * ix.inDim + i] * x[i]; z[k] = s; }
  const n = normalize(z);
  return { z: n, p: probabilities(ix, n) };
}

export function parseTextureIndex(buf: Buffer): TextureIndex {
  const len = buf.readUInt32LE(0);
  const h: Header = JSON.parse(buf.toString("utf8", 4, 4 + len));
  let o = 4 + len;
  const floats = (n: number) => { const a = new Float32Array(n); for (let i = 0; i < n; i++, o += 4) a[i] = buf.readFloatLE(o); return a; };
  const mu = floats(h.inDim), proj = floats(h.dim * h.inDim), cls = floats(h.tags * h.dim), bias = floats(h.tags);
  const ids: string[] = [], colors: LabCluster[][] = [];
  const vec = new Float32Array(h.n * h.dim), prob = new Float32Array(h.n * h.tags);
  for (let i = 0; i < h.n; i++, o += 16) {
    const x = buf.toString("hex", o, o + 16);
    ids.push(`${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`);
  }
  for (let i = 0; i < h.n; i++, o += h.dim) {
    const z = new Float32Array(h.dim);
    for (let k = 0; k < h.dim; k++) z[k] = buf.readInt8(o + k);
    const n = normalize(z);
    vec.set(n, i * h.dim);
    prob.set(probabilities({ ...h, cls, bias }, n), i * h.tags);
  }
  for (let i = 0; i < h.n; i++) { // per cluster: L×2 (u8), a (i8), b (i8), % (u8); 0 % = unused
    const c: LabCluster[] = [];
    for (let k = 0; k < COLORS; k++, o += 4) if (buf[o + 3]) c.push({ lab: [buf[o] / 2, buf.readInt8(o + 1), buf.readInt8(o + 2)], pct: buf[o + 3] });
    colors.push(c);
  }
  if (o !== buf.length) throw new Error(`texture index: ${buf.length - o} unexpected bytes`);
  return { ...h, mu, proj, cls, bias, ids, vec, prob, colors };
}

let loading: Promise<TextureIndex | null> | undefined;
/** null when the file is missing or broken — the route then uses the pgvector search. */
export function loadTextureIndex(): Promise<TextureIndex | null> {
  loading ??= fs.readFile(path.join(process.cwd(), "data", "texture-index.bin")).then(parseTextureIndex)
    .catch((e) => { console.error("[texture-index] unavailable:", e instanceof Error ? e.message : e); return null; });
  return loading;
}

/**
 * Colour similarity 0..1: LAB clusters matched best pair first, each pair moving as much of the share as both sides still
 * have. Lightness counts a quarter (a phone photo is easily a third darker), hue and chroma fully.
 */
export function colorSimilarity(q: LabCluster[], f: LabCluster[]): number {
  if (!q.length || !f.length) return 0;
  const pairs: [number, number, number][] = [];
  q.forEach((a, i) => {
    const C1 = Math.hypot(a.lab[1], a.lab[2]);
    f.forEach((b, j) => {
      const C2 = Math.hypot(b.lab[1], b.lab[2]), dL = (a.lab[0] - b.lab[0]) / 4, dC = C1 - C2;
      const dH2 = Math.max(0, (a.lab[1] - b.lab[1]) ** 2 + (a.lab[2] - b.lab[2]) ** 2 - dC * dC);
      let s = Math.max(0, 1 - Math.sqrt(dL * dL + (dC / (1 + 0.045 * C1)) ** 2 + dH2 / (1 + 0.015 * C1) ** 2) / 20);
      if ((C1 > 8 && C2 < 5) || (C1 < 5 && C2 > 8)) s *= 0.5; // coloured against neutral = another colour family
      if (s > 0) pairs.push([s, i, j]);
    });
  });
  pairs.sort((x, y) => y[0] - x[0]);
  const left = q.map((c) => c.pct), room = f.map((c) => c.pct);
  let t = 0;
  for (const [s, i, j] of pairs) { const m = Math.min(left[i], room[j]); if (m > 0) { t += (s * m) / 100; left[i] -= m; room[j] -= m; } }
  return Math.min(1, t);
}

/**
 * Similarity 0..1 to one reference colour, for the colour chips: lightness counts a third here because the user names the
 * real colour (black is not grey), unlike a photo of unknown exposure.
 */
export function chipSimilarity(ref: number[], f: LabCluster[]): number {
  const C1 = Math.hypot(ref[1], ref[2]);
  let t = 0;
  for (const c of f) {
    const dC = C1 - Math.hypot(c.lab[1], c.lab[2]), dL = (ref[0] - c.lab[0]) / 3;
    const dH2 = Math.max(0, (ref[1] - c.lab[1]) ** 2 + (ref[2] - c.lab[2]) ** 2 - dC * dC);
    t += (c.pct / 100) * Math.max(0, 1 - Math.sqrt(dL * dL + (dC / (1 + 0.045 * C1)) ** 2 + dH2 / (1 + 0.015 * C1) ** 2) / 25);
  }
  return Math.min(1, t);
}

export type TextureRow = { id: string; z: Float32Array; p: Float32Array; color: LabCluster[] };
export type TextureHit = { id: string; score: number; texture: number; pattern: number; color: number };

/** Rank the whole catalogue (plus `extra` rows newer than the file). `colorOf` scores the LAB clusters of a row, 0..1. */
export function rankTexture(ix: TextureIndex, q: { z: Float32Array; p: Float32Array }, colorOf: (c: LabCluster[]) => number, top: number, extra: TextureRow[] = [], skip: Set<string> = new Set()): TextureHit[] {
  const hits: TextureHit[] = [];
  const add = (id: string, z: Float32Array, p: Float32Array, c: LabCluster[]) => {
    if (skip.has(id)) return;
    let t = 0, s = 0;
    for (let k = 0; k < ix.dim; k++) t += q.z[k] * z[k];
    for (let k = 0; k < ix.tags; k++) s += q.p[k] * p[k];
    const color = colorOf(c);
    hits.push({ id, texture: t, pattern: s, color, score: (TEXTURE_WEIGHTS.texture * t + TEXTURE_WEIGHTS.pattern * s + TEXTURE_WEIGHTS.color * color) / TOTAL });
  };
  const newer = new Set(extra.map((r) => r.id));
  for (let i = 0; i < ix.n; i++) if (!newer.has(ix.ids[i])) add(ix.ids[i], ix.vec.subarray(i * ix.dim, (i + 1) * ix.dim), ix.prob.subarray(i * ix.tags, (i + 1) * ix.tags), ix.colors[i]);
  for (const r of extra) add(r.id, r.z, r.p, r.color);
  return hits.sort((a, b) => b.score - a.score).slice(0, top);
}
