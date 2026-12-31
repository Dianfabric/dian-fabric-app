import type { createServiceClient } from "@/lib/supabase";

/**
 * Outdoor fabrics are left out of the photo search (user decision 2026-12-31); the /fabrics list still shows them.
 * Outdoor = fabric_type or usage_types says 아웃도어. DAVIS fabrics are filed as 아웃도어 but are not outdoor, so they stay.
 */
type OutdoorRow = { fabric_type?: string | null; usage_types?: string[] | null; image_path?: string | null };
export const isOutdoor = (f: OutdoorRow): boolean =>
  !/\/DAVIS\//i.test(f.image_path || "") && ((f.fabric_type || "").includes("아웃도어") || (f.usage_types || []).includes("아웃도어"));

let cache: { at: number; ids: Promise<Set<string>> } | undefined;

/** Ids to skip, re-read every 10 minutes. If the lookup fails the search goes on (callers also check isOutdoor per row). */
export function getOutdoorFabricIds(supabase: ReturnType<typeof createServiceClient>): Promise<Set<string>> {
  if (!cache || Date.now() - cache.at > 600_000) {
    const ids = (async () => {
      const out = new Set<string>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("fabrics").select("id,fabric_type,usage_types,image_path")
          .or("fabric_type.ilike.%아웃도어%,usage_types.cs.{아웃도어}").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        for (const f of (data || []) as (OutdoorRow & { id: string })[]) if (isOutdoor(f)) out.add(f.id);
        if (!data || data.length < 1000) return out;
      }
    })().catch((e) => { cache = undefined; console.warn("[outdoor] list unavailable:", e.message); return new Set<string>(); });
    cache = { at: Date.now(), ids };
  }
  return cache.ids;
}
