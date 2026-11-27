"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SampleRequestForm from "@/app/sample/SampleRequestForm";
import type { Look, LookFabric } from "@/lib/looks";

type Props = {
  look: Look;
  fabrics: LookFabric[];
  utmSource: string;
  utmCampaign: string;
};

// Same palette as the Instagram cards (deep green on warm cream). The sample form reads these variables too.
const THEME =
  "[--navy:#1E422E] [--navy2:#5B554D] [--ink:#282623] [--muted:#9A938A] [--line:#E3DDD3] [--soft:#F8F4EC] [--paper:#FFFDF9]";

/** Pinking-shears outline as a clip-path, for a box of the given aspect ratio (width / height). */
const pinkedCache = new Map<string, string>();
function pinked(aspect: number, teeth: number) {
  const key = `${aspect}:${teeth}`;
  const hit = pinkedCache.get(key);
  if (hit) return hit;
  const W = 100;
  const H = W / aspect;
  const tx = W / teeth;
  const ny = Math.max(2, Math.round(H / tx));
  const ty = H / ny;
  const d = Math.min(tx, ty) / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < teeth; i++) pts.push([i * tx, d], [i * tx + tx / 2, 0]);
  for (let i = 0; i < ny; i++) pts.push([W - d, i * ty], [W, i * ty + ty / 2]);
  for (let i = teeth; i > 0; i--) pts.push([i * tx, H - d], [i * tx - tx / 2, H]);
  for (let i = ny; i > 0; i--) pts.push([d, i * ty], [0, i * ty - ty / 2]);
  const poly = `polygon(${pts.map(([x, y]) => `${((x / W) * 100).toFixed(2)}% ${((y / H) * 100).toFixed(2)}%`).join(",")})`;
  pinkedCache.set(key, poly);
  return poly;
}

function Swatch({
  fabric,
  aspect,
  teeth,
  sizes,
  preload = false,
  className = "",
}: {
  fabric: LookFabric;
  aspect: number;
  teeth: number;
  sizes: string;
  preload?: boolean;
  className?: string;
}) {
  return (
    <div className={`[filter:drop-shadow(0_5px_8px_rgba(40,38,35,.18))] ${className}`}>
      <div className="relative w-full bg-[var(--line)]" style={{ aspectRatio: aspect, clipPath: pinked(aspect, teeth) }}>
        {fabric.image_url ? (
          <Image
            src={fabric.image_url}
            alt={`${fabric.label} 원단 ${fabric.code}`}
            fill
            sizes={sizes}
            loading={preload ? "eager" : "lazy"}
            fetchPriority={preload ? "high" : "auto"}
            className="object-cover"
          />
        ) : null}
      </div>
    </div>
  );
}

function Check({ on, className = "" }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex h-6 w-6 items-center justify-center rounded-full border text-[13px] font-bold leading-none shadow-sm transition ${
        on ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-[var(--line)] bg-white text-[var(--navy)]"
      } ${className}`}
    >
      {on ? "✓" : "+"}
    </span>
  );
}

export default function LookLanding({ look, fabrics, utmSource, utmCampaign }: Props) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [formInView, setFormInView] = useState(false);
  const applyRef = useRef<HTMLElement>(null);

  const byCode = useMemo(() => new Map(fabrics.map((f) => [f.code, f])), [fabrics]);
  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const selection = useMemo(() => ({ ids: selected, toggle }), [selected, toggle]);
  const allOn = fabrics.length > 0 && fabrics.every((f) => selected.has(f.id));

  // Hide the floating button once the form itself is on screen.
  useEffect(() => {
    const el = applyRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setFormInView(entry.isIntersecting), { rootMargin: "0px 0px -35% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goApply = () => applyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div className={`${THEME} break-keep bg-[var(--soft)] text-[var(--ink)]`}>
      <div className="mx-auto max-w-xl px-5 pb-32">
        {/* 1. Swatch book */}
        <header className="pb-4 pt-10 sm:pt-14">
          <p className="text-[11px] font-semibold tracking-[.28em] text-[var(--navy)]">{look.eyebrow}</p>
          <h1 className="mt-3 text-[34px] font-extrabold leading-[1.2] tracking-[-0.02em] sm:text-[40px]">
            {look.title.map((line, i) => (
              <span key={i} className="block">
                {line}
              </span>
            ))}
          </h1>
          <p className="mt-4 text-[15px] leading-7 text-[var(--navy2)]">{look.lead}</p>
        </header>

        {fabrics.length ? (
          <section aria-label="이번 주 원단" className="rounded-[28px] bg-[var(--paper)] px-5 pb-6 pt-6 shadow-[0_1px_0_rgba(40,38,35,.04)]">
            <div className="grid grid-cols-2 gap-x-4 gap-y-5">
              {fabrics.map((fabric, i) => {
                const wide = i === fabrics.length - 1 && fabrics.length % 2 === 1;
                return (
                  <figure key={fabric.id} className={wide ? "col-span-2" : ""}>
                    <Swatch
                      fabric={fabric}
                      aspect={wide ? 2.4 : 1.25}
                      teeth={wide ? 26 : 12}
                      sizes={wide ? "(max-width: 640px) 90vw, 520px" : "(max-width: 640px) 45vw, 260px"}
                      preload={i < 2}
                    />
                    <figcaption className="mt-2.5 px-0.5">
                      <span className="block text-[14px] font-bold leading-snug">{fabric.label}</span>
                      <span className="block text-[12px] font-semibold tracking-wide text-[var(--muted)]">{fabric.code}</span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
            <p className="mt-6 text-center text-[13px] text-[var(--navy2)]">아래 공간에서 원단을 눌러 샘플로 담아 보세요</p>
          </section>
        ) : null}

        {/* 2. Showroom catalogue */}
        {look.spaces.map((space, si) => {
          const uses = space.uses
            .map((u) => ({ ...u, fabric: byCode.get(u.code) }))
            .filter((u): u is typeof u & { fabric: LookFabric } => !!u.fabric);
          return (
            <article key={space.image} className="pt-14">
              <p className="inline-flex rounded-full bg-[var(--navy)] px-3 py-1 text-[11px] font-semibold tracking-[.16em] text-white">
                {String(si + 1).padStart(2, "0")} · {space.tag}
              </p>
              <h2 className="mt-3 text-[26px] font-extrabold tracking-[-0.02em]">{space.title}</h2>
              <div className="relative mt-4 overflow-hidden rounded-[22px] bg-[var(--line)]">
                <Image
                  src={space.image}
                  alt={space.alt}
                  width={1080}
                  height={1350}
                  sizes="(max-width: 640px) 100vw, 536px"
                  className="h-auto w-full"
                />
                <span className="absolute right-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                  연출 이미지
                </span>
              </div>
              {uses.length ? (
                <ul className="mt-4 grid grid-cols-5 gap-2" aria-label={`${space.title}에 쓴 원단`}>
                  {uses.map(({ fabric, role }) => {
                    const on = selected.has(fabric.id);
                    return (
                      <li key={`${role}-${fabric.id}`}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          aria-label={`${role}: ${fabric.label} ${fabric.code} 샘플 ${on ? "빼기" : "담기"}`}
                          onClick={() => toggle(fabric.id)}
                          className="group relative block w-full text-center"
                        >
                          <Swatch fabric={fabric} aspect={1.3} teeth={7} sizes="80px" className={on ? "" : "opacity-95"} />
                          <Check on={on} className="absolute -right-1 -top-1.5" />
                          <span className="mt-2 block text-[12px] font-bold leading-tight">{role}</span>
                          <span className="mt-0.5 block text-[10.5px] leading-tight text-[var(--navy2)]">{fabric.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </article>
          );
        })}

        {/* 3. Fabric details */}
        {fabrics.length ? (
          <section className="pt-16" aria-labelledby="look-fabrics-title">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold tracking-[.28em] text-[var(--navy)]">FABRICS</p>
                <h2 id="look-fabrics-title" className="mt-2 text-[24px] font-extrabold tracking-[-0.02em]">
                  사진 속 원단 {fabrics.length}가지
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(allOn ? new Set() : new Set(fabrics.map((f) => f.id)))}
                className="shrink-0 rounded-full border border-[var(--navy)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--navy)]"
              >
                {allOn ? "모두 빼기" : "모두 담기"}
              </button>
            </div>
            <ul className="mt-4 divide-y divide-[var(--line)] overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--paper)]">
              {fabrics.map((fabric) => {
                const on = selected.has(fabric.id);
                const spec = [fabric.composition, fabric.width].filter(Boolean);
                return (
                  <li key={fabric.id} className="flex items-center gap-3.5 px-4 py-3.5">
                    <Swatch fabric={fabric} aspect={1.25} teeth={8} sizes="72px" className="w-[68px] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-bold leading-snug">{fabric.label}</p>
                      <p className="text-[12.5px] font-semibold tracking-wide text-[var(--navy)]">{fabric.code}</p>
                      {spec.map((line) => (
                        <p key={line} className="text-[12px] leading-snug text-[var(--navy2)]">
                          {line}
                        </p>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`${fabric.label} ${fabric.code} 샘플 ${on ? "빼기" : "담기"}`}
                      onClick={() => toggle(fabric.id)}
                      className={`shrink-0 rounded-full border px-4 py-2 text-[13px] font-bold transition ${
                        on ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-[var(--line)] bg-white text-[var(--navy)]"
                      }`}
                    >
                      {on ? "✓ 담음" : "담기"}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 px-1 text-[12px] leading-5 text-[var(--muted)]">
              사진은 연출 이미지예요. 실제 색감과 촉감은 샘플로 확인해 주세요.
            </p>
          </section>
        ) : null}

        {/* 4. Sample request */}
        <section ref={applyRef} id="apply" className="scroll-mt-20 pt-16" aria-labelledby="look-apply-title">
          <p className="text-[11px] font-semibold tracking-[.28em] text-[var(--navy)]">FABRIC SAMPLE</p>
          <h2 id="look-apply-title" className="mt-2 text-[28px] font-extrabold leading-[1.25] tracking-[-0.02em]">
            사진 속 원단,
            <br />
            직접 만져보세요
          </h2>
          <ol className="mb-6 mt-5 space-y-2.5 text-[14px] text-[var(--navy2)]">
            {["받고 싶은 원단을 담아 주세요", "받으실 주소와 연락처를 남겨 주세요", "담당자가 확인하고 샘플을 보내드려요"].map((text, i) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--navy)] text-[12px] font-bold text-white">
                  {i + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
          <SampleRequestForm
            embedded
            initialFabrics={fabrics}
            selection={selection}
            utmSource={utmSource}
            utmCampaign={utmCampaign}
          />
        </section>
      </div>

      {/* Floating call to action */}
      <div
        className={`fixed inset-x-0 bottom-0 z-40 transition duration-300 ${
          formInView ? "pointer-events-none translate-y-full opacity-0" : "translate-y-0 opacity-100"
        }`}
      >
        <div className="mx-auto max-w-xl px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            onClick={goApply}
            className="w-full rounded-2xl bg-[var(--navy)] px-6 py-4 text-[16px] font-bold text-white shadow-[0_10px_30px_rgba(30,66,46,.35)]"
          >
            {selected.size ? `샘플 ${selected.size}개 담음 · 신청하기` : "샘플 신청하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
