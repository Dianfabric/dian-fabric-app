import { NextRequest } from "next/server";
import { requireCatalogAdmin } from "@/lib/catalog-admin-auth";
import { SAMPLE_STATUS_LABELS } from "@/lib/sample-request";

const COLUMNS =
  "id,status,name,phone,email,company_name,business_type,address,address_detail,fabrics,extra_fabrics,message,privacy_agreed_at,utm_source,utm_campaign,admin_note,created_at,updated_at";

export async function GET(request: NextRequest) {
  const auth = await requireCatalogAdmin(request);
  if ("error" in auth) return auth.error;

  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get("q")?.trim() || "";
  const status = searchParams.get("status")?.trim() || "";
  const page = Math.max(Number(searchParams.get("page") || "1"), 1);
  const pageSize = Math.min(Math.max(Number(searchParams.get("pageSize") || "50"), 1), 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let select = auth.supabase
    .from("catalog_sample_requests")
    .select(COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false });

  if (query) {
    const escaped = query.replace(/[%,()]/g, "");
    const digits = escaped.replace(/\D/g, "");
    const ors = [
      `name.ilike.%${escaped}%`,
      `company_name.ilike.%${escaped}%`,
      `email.ilike.%${escaped}%`,
      `address.ilike.%${escaped}%`,
      `extra_fabrics.ilike.%${escaped}%`,
    ];
    if (digits.length >= 3) ors.push(`phone.ilike.%${digits}%`);
    select = select.or(ors.join(","));
  }
  if (Object.hasOwn(SAMPLE_STATUS_LABELS, status)) {
    select = select.eq("status", status);
  }

  const { data, error, count } = await select.range(from, to);
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  const counts = await Promise.all(
    Object.keys(SAMPLE_STATUS_LABELS).map(async (key) => {
      const { count: c } = await auth.supabase
        .from("catalog_sample_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", key);
      return [key, c || 0] as const;
    }),
  );

  return Response.json({
    requests: data || [],
    count: count || 0,
    page,
    pageSize,
    stats: Object.fromEntries(counts),
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireCatalogAdmin(request);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as { id?: unknown; status?: unknown; admin_note?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return Response.json({ error: "잘못된 신청 ID입니다." }, { status: 400 });
  }

  const update: { status?: string; admin_note?: string | null } = {};
  if (body?.status !== undefined) {
    if (typeof body.status !== "string" || !Object.hasOwn(SAMPLE_STATUS_LABELS, body.status)) {
      return Response.json({ error: "알 수 없는 상태입니다." }, { status: 400 });
    }
    update.status = body.status;
  }
  if (body?.admin_note !== undefined) {
    if (body.admin_note !== null && typeof body.admin_note !== "string") {
      return Response.json({ error: "메모 형식이 올바르지 않습니다." }, { status: 400 });
    }
    const note = (body.admin_note || "").trim().slice(0, 2000);
    update.admin_note = note || null;
  }
  if (!Object.keys(update).length) {
    return Response.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from("catalog_sample_requests")
    .update(update)
    .eq("id", id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return Response.json({ error: "신청을 찾지 못했습니다." }, { status: 404 });
  }
  return Response.json({ request: data });
}
