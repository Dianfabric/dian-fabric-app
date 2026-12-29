import { NextRequest, NextResponse, after } from "next/server";
import { embedImage, embedScales, warmDino, DINO_DTYPE, type DinoVariant } from "@/lib/dino-server";
import { imageSignature } from "@/lib/color-lab";

/**
 * POST /api/embed — server-side query featurisation for the v4 photo search.
 * Replaces the browser-side DINOv2 (q8) model download.
 *
 * Body: multipart/form-data with `image` (File), optional `variants` ("full,gray,crop,tiles")
 *   or JSON { imageBase64, variants? }.
 * `variants` = "scales" alone returns only the mosaic embeddings (second step of the search page; never captured).
 * GET warms the model up (called when the search page opens).
 * Returns: { dtype, full:{cls,mean}, gray?, crop?, tiles?, color:{wb,raw}, ms }
 */
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 12 * 1024 * 1024;
const round = (v: number[]) => v.map((x) => +x.toFixed(5)); // unit vectors: halves the response without changing rankings

export async function GET() {
  const t0 = Date.now();
  try {
    await warmDino();
    return NextResponse.json({ ready: true, ms: Date.now() - t0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("embed warm-up failed", e);
    return NextResponse.json({ ready: false }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const t0 = Date.now();
  try {
    let buf: Buffer | null = null;
    let variants: DinoVariant[] = ["full", "crop", "scales"]; // v4 representation: full CLS + centre-crop patch mean (+ zoom-out mosaics)
    const ct = request.headers.get("content-type") || "";
    if (ct.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("image");
      if (!(file instanceof Blob)) return NextResponse.json({ error: "image 파일이 필요합니다" }, { status: 400 });
      buf = Buffer.from(await file.arrayBuffer());
      const v = form.get("variants");
      if (typeof v === "string" && v) variants = v.split(",").map((s) => s.trim()) as DinoVariant[];
    } else {
      const body = await request.json();
      if (typeof body.imageBase64 !== "string") return NextResponse.json({ error: "imageBase64 가 필요합니다" }, { status: 400 });
      buf = Buffer.from(body.imageBase64.replace(/^data:image\/\w+;base64,/, ""), "base64");
      if (Array.isArray(body.variants)) variants = body.variants;
    }
    if (buf.length > MAX_BYTES) return NextResponse.json({ error: "이미지가 너무 큽니다 (12MB 이하)" }, { status: 413 });

    if (variants.length === 1 && variants[0] === "scales") {
      const scales = await embedScales(buf);
      return NextResponse.json({ dtype: DINO_DTYPE, scales: scales.map((s) => ({ scale: s.scale, full: { cls: round(s.full.cls) }, crop: { mean: round(s.crop.mean) } })), ms: Date.now() - t0 });
    }

    // Optional capture of real query photos (SEARCH_QUERY_CAPTURE=1): stored in the private "search-queries" bucket so
    // misses can be reproduced offline and a real phone-photo test set accumulates. Never blocks the response.
    let captureId: string | null = null;
    if (process.env.SEARCH_QUERY_CAPTURE === "1") {
      const d = new Date(); captureId = `${d.toISOString().slice(0, 10)}/${d.toISOString().slice(11, 19).replace(/:/g, "")}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const id = captureId, photo = buf;
      after(async () => {
        const { createServiceClient } = await import("@/lib/supabase");
        const { error } = await createServiceClient().storage.from("search-queries").upload(id, photo, { contentType: "image/jpeg", upsert: false });
        if (error) console.warn("query capture failed", error.message);
      });
    }

    const [features, color] = await Promise.all([embedImage(buf, variants), imageSignature(buf)]);
    return NextResponse.json({ dtype: DINO_DTYPE, ...features, color, captureId, ms: Date.now() - t0 });
  } catch (e) {
    console.error("embed error", e);
    return NextResponse.json({ error: "임베딩 생성 실패: " + (e instanceof Error ? e.message : String(e)) }, { status: 500 });
  }
}
