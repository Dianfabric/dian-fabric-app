// Server-side: join the stock browse list (src/content/stock-fabrics.json) with the catalogue. Unknown or inactive codes
// are dropped, so a discontinued fabric disappears from the landing without touching the list.
import manifest from "@/content/stock-fabrics.json";
import { formatComposition, formatWidth } from "@/lib/looks";
import { parseFabricCode } from "@/lib/sample-request";
import type { StockFabric, StockManifestEntry } from "@/lib/stock-fabrics";
import { createServiceClient } from "@/lib/supabase";

const norm = (s: string) => s.trim().toUpperCase();
const PAGE = 1000; // PostgREST returns at most this many rows per request

type Row = {
  id: string;
  name: string;
  color_code: string;
  image_url: string | null;
  composition_note: string | null;
  pl_percent: number | null;
  co_percent: number | null;
  li_percent: number | null;
  other_percent: number | null;
  width_mm: number | null;
};

export async function loadStockFabrics(): Promise<StockFabric[]> {
  const entries = (manifest as StockManifestEntry[])
    .map((entry) => ({ entry, code: parseFabricCode(entry.c) }))
    .filter((p) => p.code);
  const names = Array.from(new Set(entries.map((p) => p.code!.name)));
  if (!names.length) return [];

  const supabase = createServiceClient();
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("fabrics")
      .select("id, name, color_code, image_url, composition_note, pl_percent, co_percent, li_percent, other_percent, width_mm")
      .in("name", names)
      .eq("is_active", true)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as Row[]));
    if (!data || data.length < PAGE) break;
  }

  const byCode = new Map(rows.map((row) => [`${norm(row.name)}-${norm(row.color_code)}`, row]));
  const out: StockFabric[] = [];
  for (const { entry, code } of entries) {
    const row = byCode.get(`${norm(code!.name)}-${norm(code!.color)}`);
    if (!row) continue;
    out.push({
      id: row.id,
      code: entry.c,
      name: row.name,
      color_code: row.color_code,
      group: entry.g,
      composition: formatComposition(row),
      width: formatWidth(row.width_mm),
      image_url: row.image_url,
    });
  }
  return out;
}
