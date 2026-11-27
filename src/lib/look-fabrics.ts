// Server-side: join a week's fabric codes with the catalogue (one query). Codes that are unknown or hidden are dropped.
import { createServiceClient } from "@/lib/supabase";
import { formatComposition, formatWidth, type LookFabric, type LookFabricRef } from "@/lib/looks";
import { parseFabricCode } from "@/lib/sample-request";

const norm = (s: string) => s.trim().toUpperCase();

export async function findLookFabrics(refs: LookFabricRef[]): Promise<LookFabric[]> {
  const parsed = refs.map((ref) => ({ ref, code: parseFabricCode(ref.code) })).filter((p) => p.code);
  if (!parsed.length) return [];

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("fabrics")
    .select("id, name, color_code, image_url, composition_note, pl_percent, co_percent, li_percent, other_percent, width_mm, fabric_type")
    .in("name", Array.from(new Set(parsed.map((p) => p.code!.name))))
    .eq("is_active", true);
  if (error) throw new Error(error.message);

  const byCode = new Map((data || []).map((row) => [`${norm(row.name)}-${norm(row.color_code)}`, row]));
  const out: LookFabric[] = [];
  for (const { ref, code } of parsed) {
    const row = byCode.get(`${norm(code!.name)}-${norm(code!.color)}`);
    if (!row) {
      console.warn("[look] fabric not found or inactive:", ref.code);
      continue;
    }
    out.push({
      ...ref,
      id: row.id,
      name: row.name,
      color_code: row.color_code,
      image_url: row.image_url,
      composition: formatComposition(row),
      width: formatWidth(row.width_mm),
      fabric_type: row.fabric_type,
    });
  }
  return out;
}
