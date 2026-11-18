// Shared rules for the no-login sample request landing (/sample) and its API.

export const SAMPLE_MAX_FABRICS = 10;

export const SAMPLE_BUSINESS_TYPES = ["인테리어·디자인", "가구 제조", "리테일·쇼룸", "개인", "기타"] as const;

export const SAMPLE_STATUS_LABELS: Record<string, string> = {
  new: "접수",
  shipped: "발송완료",
  cancelled: "취소",
};

export const SAMPLE_LIMITS = {
  name: 50,
  phone: 20,
  email: 100,
  companyName: 80,
  address: 200,
  addressDetail: 100,
  message: 1000,
  extraFabrics: 500,
} as const;

/** Submissions faster than this after the form appeared are treated as bots. */
export const SAMPLE_MIN_FILL_MS = 3000;

export type SampleFabric = {
  id: string;
  name: string;
  color_code: string;
  image_url: string | null;
};

export type SampleRequestPayload = {
  fabricIds: string[];
  extraFabrics: string;
  name: string;
  phone: string;
  email: string;
  companyName: string;
  businessType: string;
  address: string;
  addressDetail: string;
  message: string;
  privacyAgreed: boolean;
  website: string; // honeypot, must stay empty
  elapsedMs: number;
  utmSource: string;
  utmCampaign: string;
};

export function phoneDigits(value: string) {
  return value.replace(/\D/g, "");
}

/** Korean phone numbers: 0 + 8~10 digits (02-123-4567 … 010-1234-5678). */
export function isValidPhone(value: string) {
  return /^0\d{8,10}$/.test(phoneDigits(value));
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** "LD2101P-05", "LD2101P#05", "LD2101P 05" → { name: "LD2101P", color: "05" } (split at the LAST separator). */
export function parseFabricCode(code: string): { name: string; color: string } | null {
  const m = code.trim().match(/^(.*\S)[\s\-#]+([^\s\-#]+)$/);
  return m ? { name: m[1], color: m[2] } : null;
}

/** Escape LIKE wildcards so ilike works as a case-insensitive exact match. */
export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export type SampleFieldError = { field: string; error: string };

/** Returns the first problem found, or null when the payload is acceptable. */
export function validateSamplePayload(p: SampleRequestPayload): SampleFieldError | null {
  if (!p.fabricIds.length && !p.extraFabrics.trim()) {
    return { field: "fabrics", error: "받아보실 원단을 하나 이상 선택하거나 적어 주세요." };
  }
  if (p.fabricIds.length > SAMPLE_MAX_FABRICS) {
    return { field: "fabrics", error: `원단은 한 번에 ${SAMPLE_MAX_FABRICS}개까지 신청할 수 있습니다.` };
  }
  if (p.extraFabrics.length > SAMPLE_LIMITS.extraFabrics) {
    return { field: "extraFabrics", error: `추가 원단은 ${SAMPLE_LIMITS.extraFabrics}자 이내로 적어 주세요.` };
  }
  if (!p.name.trim()) return { field: "name", error: "성함을 입력해 주세요." };
  if (p.name.trim().length > SAMPLE_LIMITS.name) return { field: "name", error: "성함이 너무 깁니다." };
  if (!isValidPhone(p.phone)) return { field: "phone", error: "연락처를 정확히 입력해 주세요. (예: 010-1234-5678)" };
  if (p.email.trim() && (!isValidEmail(p.email.trim()) || p.email.trim().length > SAMPLE_LIMITS.email)) {
    return { field: "email", error: "이메일 형식을 확인해 주세요." };
  }
  if (p.companyName.length > SAMPLE_LIMITS.companyName) return { field: "companyName", error: "회사명이 너무 깁니다." };
  if (p.businessType && !(SAMPLE_BUSINESS_TYPES as readonly string[]).includes(p.businessType)) {
    return { field: "businessType", error: "업종을 다시 선택해 주세요." };
  }
  if (!p.address.trim()) return { field: "address", error: "샘플 받으실 주소를 입력해 주세요." };
  if (p.address.trim().length > SAMPLE_LIMITS.address) return { field: "address", error: "주소가 너무 깁니다." };
  if (p.addressDetail.length > SAMPLE_LIMITS.addressDetail) return { field: "addressDetail", error: "상세주소가 너무 깁니다." };
  if (p.message.length > SAMPLE_LIMITS.message) return { field: "message", error: `요청사항은 ${SAMPLE_LIMITS.message}자 이내로 적어 주세요.` };
  if (!p.privacyAgreed) return { field: "privacyAgreed", error: "개인정보 수집·이용에 동의해 주세요." };
  return null;
}
