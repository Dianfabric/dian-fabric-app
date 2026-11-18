// Server-side fabric lookups for the sample request landing (/sample) and its API.
import { createServiceClient } from "@/lib/supabase";
import { escapeLike, parseFabricCode, SAMPLE_MAX_FABRICS, type SampleFabric } from "@/lib/sample-request";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "?f=LD2101P-05,LD2335P-03" → active fabrics in the given order (unknown codes are skipped). */
export async function findFabricsByCodes(raw: string | string[] | undefined): Promise<SampleFabric[]> {
  const codes = (Array.isArray(raw) ? raw.join(",") : raw || "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, SAMPLE_MAX_FABRICS);
  if (!codes.length) return [];

  const supabase = createServiceClient();
  const found = await Promise.all(
    codes.map(async (code) => {
      const parsed = parseFabricCode(code);
      if (!parsed) return null;
      const { data } = await supabase
        .from("fabrics")
        .select("id, name, color_code, image_url")
        .ilike("name", escapeLike(parsed.name))
        .ilike("color_code", escapeLike(parsed.color))
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();
      return (data as SampleFabric | null) || null;
    }),
  );

  const seen = new Set<string>();
  return found.filter((f): f is SampleFabric => !!f && !seen.has(f.id) && !!seen.add(f.id));
}

/** Snapshot of the requested fabrics for storage; ids that are malformed, unknown or hidden are dropped. */
export async function snapshotFabricsByIds(ids: string[]): Promise<{ id: string; name: string; color_code: string }[]> {
  const clean = Array.from(new Set(ids.filter((id) => UUID_RE.test(id)))).slice(0, SAMPLE_MAX_FABRICS);
  if (!clean.length) return [];
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("fabrics")
    .select("id, name, color_code")
    .in("id", clean)
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  const byId = new Map((data || []).map((r) => [r.id as string, r as { id: string; name: string; color_code: string }]));
  return clean.map((id) => byId.get(id)).filter((r): r is { id: string; name: string; color_code: string } => !!r);
}
