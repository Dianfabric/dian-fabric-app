import { createClient } from "@supabase/supabase-js";
import { snapshotFabricsByIds } from "@/lib/sample-fabrics";
import {
  phoneDigits,
  SAMPLE_MIN_FILL_MS,
  validateSamplePayload,
  type SampleRequestPayload,
} from "@/lib/sample-request";

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

function readPayload(body: Record<string, unknown>): SampleRequestPayload {
  return {
    fabricIds: Array.isArray(body.fabricIds) ? body.fabricIds.filter((v): v is string => typeof v === "string").slice(0, 20) : [],
    extraFabrics: str(body.extraFabrics),
    name: str(body.name),
    phone: str(body.phone, 40),
    email: str(body.email, 200),
    companyName: str(body.companyName),
    businessType: str(body.businessType, 40),
    address: str(body.address),
    addressDetail: str(body.addressDetail),
    message: str(body.message),
    privacyAgreed: body.privacyAgreed === true,
    website: str(body.website, 200),
    elapsedMs: typeof body.elapsedMs === "number" ? body.elapsedMs : 0,
    utmSource: str(body.utmSource, 100),
    utmCampaign: str(body.utmCampaign, 100),
  };
}

const RPC_ERRORS: Record<string, { status: number; field: string; error: string }> = {
  privacy: { status: 400, field: "privacyAgreed", error: "개인정보 수집·이용에 동의해 주세요." },
  phone: { status: 400, field: "phone", error: "연락처를 정확히 입력해 주세요. (예: 010-1234-5678)" },
  fabrics: { status: 400, field: "fabrics", error: "받아보실 원단을 하나 이상 선택하거나 적어 주세요." },
  duplicate: { status: 409, field: "phone", error: "같은 연락처로 방금 접수된 신청이 있습니다. 잠시 후 다시 시도해 주세요." },
};

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const payload = readPayload(body);

  // Bots: filled the hidden field or submitted instantly. Answer like a success, store nothing.
  if (payload.website.trim() || payload.elapsedMs < SAMPLE_MIN_FILL_MS) {
    return Response.json({ ok: true });
  }

  const invalid = validateSamplePayload(payload);
  if (invalid) return Response.json(invalid, { status: 400 });

  let fabrics: { id: string; name: string; color_code: string }[];
  try {
    fabrics = await snapshotFabricsByIds(payload.fabricIds);
  } catch {
    return Response.json({ error: "원단 정보를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." }, { status: 502 });
  }
  if (!fabrics.length && !payload.extraFabrics.trim()) {
    const { field, error } = RPC_ERRORS.fabrics;
    return Response.json({ field, error }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_CATALOG_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_CATALOG_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return Response.json({ error: "신청 접수 설정이 누락되었습니다." }, { status: 500 });
  }
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data, error } = await supabase.rpc("submit_catalog_sample_request", {
    p_name: payload.name.trim(),
    p_phone: phoneDigits(payload.phone),
    p_email: payload.email.trim(),
    p_company_name: payload.companyName.trim(),
    p_business_type: payload.businessType,
    p_address: payload.address.trim(),
    p_address_detail: payload.addressDetail.trim(),
    p_fabrics: fabrics,
    p_extra_fabrics: payload.extraFabrics.trim(),
    p_message: payload.message.trim(),
    p_privacy_agreed: payload.privacyAgreed,
    p_utm_source: payload.utmSource,
    p_utm_campaign: payload.utmCampaign,
  });

  if (error) {
    console.error("[sample-requests] rpc failed:", error.code, error.message);
    return Response.json(
      { error: "신청을 저장하지 못했습니다. 잠시 후 다시 시도하시거나 고객센터 1600-1435로 연락해 주세요." },
      { status: 500 },
    );
  }

  const result = (data || {}) as { ok?: boolean; code?: string };
  if (!result.ok) {
    const mapped = RPC_ERRORS[result.code || ""] || { status: 400, field: "", error: "신청 내용을 다시 확인해 주세요." };
    return Response.json({ field: mapped.field, error: mapped.error }, { status: mapped.status });
  }
  return Response.json({ ok: true });
}
