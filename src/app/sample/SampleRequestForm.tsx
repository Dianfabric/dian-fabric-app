"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  SAMPLE_BUSINESS_TYPES,
  SAMPLE_LIMITS,
  SAMPLE_MAX_FABRICS,
  validateSamplePayload,
  type SampleFabric,
  type SampleRequestPayload,
} from "@/lib/sample-request";

type Props = {
  initialFabrics: SampleFabric[];
  utmSource: string;
  utmCampaign: string;
  /** Landing pages that let people pick fabrics elsewhere on the page pass the selection in (controlled mode). */
  selection?: { ids: ReadonlySet<string>; toggle: (id: string) => void };
  /** Fabrics added from a browse section (controlled mode only): listed separately, tapping one removes it. */
  pickedFabrics?: SampleFabric[];
  /** Shows a "browse more fabrics" link under the fabric cards. */
  onBrowseMore?: () => void;
  /** Rendered inside another page: no page background, no page header. */
  embedded?: boolean;
};

type Fields = {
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
  website: string;
};

const EMPTY: Fields = {
  extraFabrics: "",
  name: "",
  phone: "",
  email: "",
  companyName: "",
  businessType: "",
  address: "",
  addressDetail: "",
  message: "",
  privacyAgreed: false,
  website: "",
};

// Field name (as reported by validation/API) → element id to focus.
const FOCUS_ID: Record<string, string> = {
  fabrics: "sample-extra",
  extraFabrics: "sample-extra",
  name: "sample-name",
  phone: "sample-phone",
  email: "sample-email",
  companyName: "sample-company",
  businessType: "sample-business",
  address: "sample-address",
  addressDetail: "sample-address-detail",
  message: "sample-message",
  privacyAgreed: "sample-privacy",
};

const inputClass =
  "w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base text-[var(--ink)] outline-none transition focus:border-[var(--navy)] sm:text-sm aria-[invalid=true]:border-red-400";

function Section({ step, title, children }: { step: string; title: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--navy)] text-xs font-bold text-white">{step}</span>
        <h2 className="text-lg font-bold text-[var(--navy)]">{title}</h2>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({
  id,
  label,
  required,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[var(--navy)]">
        {label}
        {required ? <span className="ml-1 text-red-500">*</span> : <span className="ml-1.5 text-xs font-normal text-[var(--muted)]">선택</span>}
      </label>
      {children}
      {hint && !error ? <p className="mt-1.5 text-xs text-[var(--muted)]">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-semibold text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Milliseconds since `start` (0 when the form has not mounted yet); used by the bot check on submit. */
const elapsedSince = (start: number) => (start ? Date.now() - start : 0);

/** A fabric card: week fabrics toggle on/off, picked ones (removable) disappear when tapped. */
function FabricCard({
  fabric,
  on,
  removable,
  embedded,
  onToggle,
}: {
  fabric: SampleFabric;
  on: boolean;
  removable: boolean;
  embedded: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      type="button"
      role={removable ? undefined : "checkbox"}
      aria-checked={removable ? undefined : on}
      aria-label={removable ? `${fabric.name} #${fabric.color_code} 빼기` : undefined}
      onClick={() => onToggle(fabric.id)}
      className={`overflow-hidden rounded-2xl border-2 bg-white text-left transition ${
        on ? "border-[var(--navy)]" : "border-[var(--line)] opacity-60"
      }`}
    >
      <div className="relative aspect-square bg-[var(--soft)]">
        {fabric.image_url ? (
          <Image src={fabric.image_url} alt={`${fabric.name} #${fabric.color_code}`} fill sizes="(max-width: 640px) 50vw, 200px" className="object-cover" />
        ) : null}
        {removable ? (
          <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-xs font-bold text-white" aria-hidden>
            ✕
          </span>
        ) : (
          <span
            className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold ${
              on ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-white bg-white/80 text-transparent"
            }`}
            aria-hidden
          >
            ✓
          </span>
        )}
      </div>
      <div className={embedded ? "px-2.5 py-2" : "px-3 py-2.5"}>
        <p className={`truncate font-bold text-[var(--navy)] ${embedded ? "text-[13px]" : "text-sm"}`}>{fabric.name}</p>
        <p className="text-xs text-[var(--navy2)]">#{fabric.color_code}</p>
      </div>
    </button>
  );
}

export default function SampleRequestForm({
  initialFabrics,
  utmSource,
  utmCampaign,
  selection,
  pickedFabrics = [],
  onBrowseMore,
  embedded = false,
}: Props) {
  const [ownSelected, setOwnSelected] = useState<Set<string>>(() => new Set(initialFabrics.map((f) => f.id)));
  const selected: ReadonlySet<string> = selection ? selection.ids : ownSelected;
  const rootRef = useRef<HTMLDivElement>(null);
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const startedAt = useRef(0);

  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  function set<K extends keyof Fields>(key: K, value: Fields[K]) {
    setFields((prev) => ({ ...prev, [key]: value }));
    if (errors[key] || (key === "extraFabrics" && errors.fabrics)) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        if (key === "extraFabrics") delete next.fabrics;
        return next;
      });
    }
  }

  function toggleFabric(id: string) {
    if (selection) selection.toggle(id);
    else
      setOwnSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    if (errors.fabrics) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.fabrics;
        return next;
      });
    }
  }

  function showError(field: string, message: string) {
    setErrors(field ? { [field]: message } : {});
    setFormError(field ? null : message);
    const el = document.getElementById(FOCUS_ID[field] || "");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;

    const payload: SampleRequestPayload = {
      ...fields,
      fabricIds: Array.from(new Set([...initialFabrics, ...pickedFabrics].filter((f) => selected.has(f.id)).map((f) => f.id))),
      elapsedMs: elapsedSince(startedAt.current),
      utmSource,
      utmCampaign,
    };

    const invalid = validateSamplePayload(payload);
    if (invalid) {
      showError(invalid.field, invalid.error);
      return;
    }

    setStatus("sending");
    setFormError(null);
    try {
      const res = await fetch("/api/sample-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; field?: string; error?: string };
      if (res.ok && json.ok) {
        setStatus("done");
        if (embedded) requestAnimationFrame(() => rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
        else window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setStatus("idle");
      showError(json.field || "", json.error || "신청을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } catch {
      setStatus("idle");
      showError("", "네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
    }
  }

  if (status === "done") {
    const Title = embedded ? "h2" : "h1";
    return (
      <div ref={rootRef} className={embedded ? "scroll-mt-24" : "px-4 py-16"}>
        <div className="mx-auto max-w-xl rounded-3xl border border-[var(--line)] bg-white p-8 text-center shadow-sm sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--navy)] text-2xl text-white" aria-hidden>
            ✓
          </div>
          <Title className="mt-6 text-2xl font-extrabold text-[var(--navy)]">샘플 신청이 접수되었습니다</Title>
          <p className="mt-3 leading-7 text-[var(--navy2)]">담당자가 확인 후 연락드립니다.</p>
          <p className="mt-6 text-sm text-[var(--navy2)]">
            문의: 고객센터{" "}
            <a href="tel:1600-1435" className="font-bold text-[var(--navy)] underline">
              1600-1435
            </a>
          </p>
          <Link
            href="/fabrics"
            className="mt-8 inline-flex rounded-2xl border border-[var(--line)] bg-white px-5 py-3 text-sm font-bold text-[var(--navy)]"
          >
            원단 컬렉션 둘러보기
          </Link>
        </div>
      </div>
    );
  }

  const selectedCount = new Set([...initialFabrics, ...pickedFabrics].filter((f) => selected.has(f.id)).map((f) => f.id)).size;
  // In controlled mode the selection can change outside this form, so a "pick a fabric" error goes away on its own.
  const fabricsError = selectedCount ? undefined : errors.fabrics;

  return (
    <div ref={rootRef} className={embedded ? "scroll-mt-24" : "bg-[var(--soft)] px-4 pb-16 pt-10 sm:pt-14"}>
      <form onSubmit={onSubmit} noValidate className="mx-auto max-w-2xl space-y-5">
        {embedded ? null : (
          <header className="px-1 pb-2">
            <p className="text-xs font-bold tracking-[.22em] text-[var(--muted)]">SAMPLE REQUEST</p>
            <h1 className="mt-2 text-3xl font-extrabold text-[var(--navy)]">원단 샘플 신청</h1>
            <p className="mt-3 leading-7 text-[var(--navy2)]">
              보고 싶은 원단을 실물 샘플로 받아보세요.
              <br className="hidden sm:block" /> 로그인 없이 이 페이지에서 바로 신청할 수 있습니다.
            </p>
          </header>
        )}

        <Section step="1" title="신청 원단">
          {initialFabrics.length || pickedFabrics.length || onBrowseMore ? (
            <div>
              <p className="mb-3 text-sm text-[var(--navy2)]">
                선택한 원단 <strong className="text-[var(--navy)]">{selectedCount}</strong>개 ·{" "}
                {onBrowseMore ? `한 번에 최대 ${SAMPLE_MAX_FABRICS}개` : "누르면 선택이 바뀝니다"}
              </p>
              {initialFabrics.length ? (
                <>
                  {pickedFabrics.length ? <p className="mb-2 text-xs font-bold text-[var(--muted)]">이번 주 원단</p> : null}
                  <div className={`grid gap-3 ${embedded ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-3"}`}>
                    {initialFabrics.map((fabric) => (
                      <FabricCard key={fabric.id} fabric={fabric} on={selected.has(fabric.id)} removable={false} embedded={embedded} onToggle={toggleFabric} />
                    ))}
                  </div>
                </>
              ) : null}
              {pickedFabrics.length ? (
                <>
                  <p className="mb-2 mt-4 text-xs font-bold text-[var(--muted)]">둘러보기에서 담은 원단</p>
                  <div className={`grid gap-3 ${embedded ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-3"}`}>
                    {pickedFabrics.map((fabric) => (
                      <FabricCard key={fabric.id} fabric={fabric} on={selected.has(fabric.id)} removable embedded={embedded} onToggle={toggleFabric} />
                    ))}
                  </div>
                </>
              ) : null}
              {onBrowseMore ? (
                <button type="button" onClick={onBrowseMore} className="mt-3 text-sm font-bold text-[var(--navy)]">
                  + 재고 원단 더 둘러보기
                </button>
              ) : null}
            </div>
          ) : null}
          <Field
            id="sample-extra"
            label={initialFabrics.length ? "그 외 원하는 원단" : "받아보실 원단"}
            required={!initialFabrics.length}
            error={fabricsError || errors.extraFabrics}
            hint={
              <>
                원단명과 컬러번호를 쉼표로 구분해 적어 주세요. 예: <span className="whitespace-nowrap">LD2101P-05</span>,{" "}
                <span className="whitespace-nowrap">LD2335P-03</span>
              </>
            }
          >
            <textarea
              id="sample-extra"
              rows={2}
              maxLength={SAMPLE_LIMITS.extraFabrics}
              value={fields.extraFabrics}
              onChange={(e) => set("extraFabrics", e.target.value)}
              aria-invalid={!!(fabricsError || errors.extraFabrics)}
              aria-describedby={fabricsError || errors.extraFabrics ? "sample-extra-error" : undefined}
              className={`${inputClass} resize-none`}
            />
          </Field>
        </Section>

        <Section step="2" title="신청하시는 분">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="sample-name" label="성함" required error={errors.name}>
              <input
                id="sample-name"
                autoComplete="name"
                maxLength={SAMPLE_LIMITS.name}
                value={fields.name}
                onChange={(e) => set("name", e.target.value)}
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? "sample-name-error" : undefined}
                className={inputClass}
              />
            </Field>
            <Field id="sample-phone" label="연락처" required error={errors.phone}>
              <input
                id="sample-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="010-1234-5678"
                maxLength={SAMPLE_LIMITS.phone}
                value={fields.phone}
                onChange={(e) => set("phone", e.target.value)}
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? "sample-phone-error" : undefined}
                className={inputClass}
              />
            </Field>
            <Field id="sample-email" label="이메일" error={errors.email}>
              <input
                id="sample-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={SAMPLE_LIMITS.email}
                value={fields.email}
                onChange={(e) => set("email", e.target.value)}
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "sample-email-error" : undefined}
                className={inputClass}
              />
            </Field>
            <Field id="sample-company" label="회사 / 상호" error={errors.companyName}>
              <input
                id="sample-company"
                autoComplete="organization"
                maxLength={SAMPLE_LIMITS.companyName}
                value={fields.companyName}
                onChange={(e) => set("companyName", e.target.value)}
                aria-invalid={!!errors.companyName}
                className={inputClass}
              />
            </Field>
          </div>
          <div>
            <p id="sample-business-label" className="mb-1.5 text-sm font-semibold text-[var(--navy)]">
              업종<span className="ml-1.5 text-xs font-normal text-[var(--muted)]">선택</span>
            </p>
            <div id="sample-business" role="radiogroup" aria-labelledby="sample-business-label" tabIndex={-1} className="flex flex-wrap gap-2">
              {SAMPLE_BUSINESS_TYPES.map((type) => {
                const on = fields.businessType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set("businessType", on ? "" : type)}
                    className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                      on ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-[var(--line)] bg-white text-[var(--navy2)]"
                    }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
            {errors.businessType ? <p className="mt-1.5 text-xs font-semibold text-red-600">{errors.businessType}</p> : null}
          </div>
        </Section>

        <Section step="3" title="샘플 받으실 주소">
          <Field id="sample-address" label="주소" required error={errors.address}>
            <input
              id="sample-address"
              autoComplete="street-address"
              placeholder="도로명 또는 지번 주소"
              maxLength={SAMPLE_LIMITS.address}
              value={fields.address}
              onChange={(e) => set("address", e.target.value)}
              aria-invalid={!!errors.address}
              aria-describedby={errors.address ? "sample-address-error" : undefined}
              className={inputClass}
            />
          </Field>
          <Field id="sample-address-detail" label="상세주소" error={errors.addressDetail}>
            <input
              id="sample-address-detail"
              placeholder="동·호수, 건물명 등"
              maxLength={SAMPLE_LIMITS.addressDetail}
              value={fields.addressDetail}
              onChange={(e) => set("addressDetail", e.target.value)}
              aria-invalid={!!errors.addressDetail}
              className={inputClass}
            />
          </Field>
          <Field id="sample-message" label="요청사항" error={errors.message}>
            <textarea
              id="sample-message"
              rows={3}
              maxLength={SAMPLE_LIMITS.message}
              placeholder="사용하실 곳(소파, 커튼 등)이나 궁금한 점을 적어 주세요."
              value={fields.message}
              onChange={(e) => set("message", e.target.value)}
              aria-invalid={!!errors.message}
              className={`${inputClass} resize-none`}
            />
          </Field>
        </Section>

        <section className="rounded-3xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-7">
          <label htmlFor="sample-privacy" className="flex cursor-pointer items-start gap-3">
            <input
              id="sample-privacy"
              type="checkbox"
              checked={fields.privacyAgreed}
              onChange={(e) => set("privacyAgreed", e.target.checked)}
              aria-invalid={!!errors.privacyAgreed}
              aria-describedby="sample-privacy-detail"
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--navy)]"
            />
            <span className="text-sm font-bold text-[var(--navy)]">
              <span className="text-red-500">[필수]</span> 개인정보 수집·이용에 동의합니다
            </span>
          </label>
          <dl id="sample-privacy-detail" className="mt-4 space-y-2 rounded-2xl bg-[var(--soft)] p-4 text-xs leading-6 text-[var(--navy2)]">
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 font-bold text-[var(--navy)]">수집 항목</dt>
              <dd>필수: 성함, 연락처, 샘플 받으실 주소 · 선택: 이메일, 회사/상호, 업종, 요청사항</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 font-bold text-[var(--navy)]">이용 목적</dt>
              <dd>원단 샘플 발송 및 원단 상담</dd>
            </div>
            <div className="flex gap-3">
              <dt className="w-16 shrink-0 font-bold text-[var(--navy)]">보유 기간</dt>
              <dd>신청일로부터 1년 (삭제를 요청하시면 지체 없이 파기합니다)</dd>
            </div>
            <p className="pt-1">
              동의를 거부할 수 있으나, 거부 시 샘플 신청이 제한됩니다. 자세한 내용은{" "}
              <Link href="/privacy" className="font-semibold underline" target="_blank">
                개인정보처리방침
              </Link>
              을 확인해 주세요.
            </p>
          </dl>
          {errors.privacyAgreed ? <p id="sample-privacy-error" className="mt-2 text-xs font-semibold text-red-600">{errors.privacyAgreed}</p> : null}
        </section>

        {/* Honeypot: hidden from people, bots tend to fill it. */}
        <div aria-hidden className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
          <label htmlFor="sample-website">웹사이트</label>
          <input
            id="sample-website"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={fields.website}
            onChange={(e) => set("website", e.target.value)}
          />
        </div>

        {formError ? (
          <div role="alert" className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">
            {formError}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={status === "sending"}
          className="w-full rounded-2xl bg-[var(--navy)] px-6 py-4 text-base font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
        >
          {status === "sending" ? "신청 중…" : "샘플 신청하기"}
        </button>
        <p className="text-center text-xs text-[var(--muted)]">
          문의: 고객센터{" "}
          <a href="tel:1600-1435" className="font-semibold underline">
            1600-1435
          </a>
        </p>
      </form>
    </div>
  );
}
