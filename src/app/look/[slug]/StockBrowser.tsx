"use client";

// "재고 원단 더 둘러보기": every stock fabric as a pinked swatch, filtered by colour group or code. Tapping one opens a
// bottom sheet with the same living room, only the sofa fabric changed, and a button that adds it to the sample form.
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  STOCK_GROUPS,
  stockRoomUrl,
  stockSwatchUrl,
  type StockFabric,
  type StockFabricsResponse,
  type StockGroup,
} from "@/lib/stock-fabrics";
import { pinked } from "./pinked";

const PAGE = 24;
const CLIP = pinked(1, 9);
const SMALL_CLIP = pinked(1, 6);

type Props = {
  selected: ReadonlySet<string>;
  onToggle: (fabric: StockFabric) => void;
  /** The sample limit is reached: nothing more can be added. */
  full: boolean;
  max: number;
  id?: string;
};

const normCode = (s: string) => s.toUpperCase().replace(/[\s#\-_]+/g, "");

function PinkedThumb({ base, code, clip, sizes, className = "" }: { base: string; code: string; clip: string; sizes: string; className?: string }) {
  return (
    <div className={`[filter:drop-shadow(0_4px_6px_rgba(40,38,35,.16))] ${className}`}>
      <div className="relative aspect-square w-full bg-[var(--line)]" style={{ clipPath: clip }}>
        <Image src={stockSwatchUrl(base, code)} alt="" fill unoptimized sizes={sizes} loading="lazy" className="object-cover" />
      </div>
    </div>
  );
}

export default function StockBrowser({ selected, onToggle, full, max, id = "stock" }: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const [data, setData] = useState<StockFabricsResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<StockGroup | "all">("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  // what the sheet's big picture shows; kept while the visitor moves between fabrics and between openings
  const [view, setView] = useState<SheetView>("room");

  // Fetch the list only when the section gets close to the screen.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let started = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || started) return;
        started = true;
        io.disconnect();
        fetch("/api/stock-fabrics")
          .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
          .then((json: StockFabricsResponse) => setData(json))
          .catch(() => setFailed(true));
      },
      { rootMargin: "1500px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const list = useMemo(() => {
    if (!data) return [];
    const q = normCode(query.trim());
    return data.fabrics.filter((f) => (group === "all" || f.group === group) && (!q || normCode(f.code).includes(q)));
  }, [data, group, query]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of data?.fabrics || []) m.set(f.group, (m.get(f.group) || 0) + 1);
    return m;
  }, [data]);

  const pickGroup = (g: StockGroup | "all") => {
    setGroup(g);
    setShown(PAGE);
  };

  const base = data?.base || "";
  const total = data?.fabrics.length;

  return (
    <section ref={rootRef} id={id} className="scroll-mt-6 pt-16" aria-labelledby="stock-title">
      <p className="text-[11px] font-semibold tracking-[.28em] text-[var(--navy)]">STOCK FABRICS</p>
      <h2 id="stock-title" className="mt-2 text-[26px] font-extrabold tracking-[-0.02em]">
        재고 원단 더 둘러보기
      </h2>
      <p className="mt-3 text-[14.5px] leading-7 text-[var(--navy2)]">
        {total ? `${total}가지` : "재고"} 원단을 모두 같은 거실 소파에 씌워 봤어요.
        <br />
        눌러서 보고, 마음에 들면 함께 담으세요.
      </p>

      <label className="mt-5 flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2.5 focus-within:border-[var(--navy)]">
        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden>
          <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="m13 13 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
          placeholder="원단 번호 검색 (예: LD1906P)"
          aria-label="원단 번호 검색"
          className="w-full bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]"
        />
      </label>

      {/* all colours wrap onto a few lines so every one is visible at once (no sideways scrolling) */}
      <div className="mt-3">
        <div className="flex flex-wrap gap-1.5">
          {[{ key: "all" as const, label: "전체", dot: "" }, ...STOCK_GROUPS].map((g) => {
            const on = group === g.key;
            const n = g.key === "all" ? total : counts.get(g.key);
            return (
              <button
                key={g.key}
                type="button"
                aria-pressed={on}
                onClick={() => pickGroup(g.key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition ${
                  on ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-[var(--line)] bg-[var(--paper)] text-[var(--navy2)]"
                }`}
              >
                {g.dot ? <span className="h-2.5 w-2.5 rounded-full border border-black/10" style={{ background: g.dot }} aria-hidden /> : null}
                {g.label}
                {n ? <span className={on ? "text-white/70" : "text-[var(--muted)]"}>{n}</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      {failed ? (
        <p className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--paper)] px-4 py-5 text-[14px] leading-6 text-[var(--navy2)]">
          원단 목록을 불러오지 못했어요. 원하는 원단 번호를 아래 신청서에 적어 주셔도 돼요.
        </p>
      ) : !data ? (
        <div className="mt-5 grid grid-cols-3 gap-x-3 gap-y-5" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i}>
              <div className="aspect-square animate-pulse bg-[var(--line)]" style={{ clipPath: CLIP }} />
              <div className="mx-auto mt-2 h-3 w-16 animate-pulse rounded bg-[var(--line)]" />
            </div>
          ))}
        </div>
      ) : list.length ? (
        <>
          <p className="mb-3 mt-4 px-0.5 text-[13px] text-[var(--muted)]">
            <b className="text-[var(--ink)]">{list.length}</b>가지 · 밝은 색부터
          </p>
          <ul className="grid grid-cols-3 gap-x-3 gap-y-5">
            {list.slice(0, shown).map((f, i) => {
              const on = selected.has(f.id);
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(i)}
                    aria-label={`${f.code} 소파 연출 이미지 보기${on ? " (담음)" : ""}`}
                    className="relative block w-full text-center"
                  >
                    <PinkedThumb base={base} code={f.code} clip={CLIP} sizes="(max-width: 640px) 30vw, 170px" />
                    {on ? (
                      <span className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--navy)] text-[13px] font-extrabold text-white shadow" aria-hidden>
                        ✓
                      </span>
                    ) : null}
                    <span className="mt-1.5 block truncate text-[12.5px] font-bold tracking-wide">{f.code}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown < list.length ? (
            <button
              type="button"
              onClick={() => setShown((n) => n + PAGE)}
              className="mt-6 w-full rounded-xl border border-[var(--navy)] py-3 text-[14px] font-bold text-[var(--navy)]"
            >
              더 보기 <span className="font-semibold text-[var(--muted)]">({shown} / {list.length})</span>
            </button>
          ) : null}
        </>
      ) : (
        <p className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--paper)] px-4 py-5 text-[14px] leading-6 text-[var(--navy2)]">
          찾는 원단이 없어요. 번호를 다시 확인하거나, 아래 신청서에 직접 적어 주세요.
        </p>
      )}

      {open !== null && list[open] ? (
        <StockSheet
          list={list}
          index={open}
          base={base}
          view={view}
          onView={setView}
          selected={selected}
          onToggle={onToggle}
          full={full}
          max={max}
          onIndex={(i) => {
            setOpen(i);
            if (i >= shown) setShown(Math.ceil((i + 1) / PAGE) * PAGE);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

type SheetView = "room" | "fabric";

function StockSheet({
  list,
  index,
  base,
  view: wanted,
  onView,
  selected,
  onToggle,
  full,
  max,
  onIndex,
  onClose,
}: {
  list: StockFabric[];
  index: number;
  base: string;
  view: SheetView;
  onView: (v: SheetView) => void;
  selected: ReadonlySet<string>;
  onToggle: (fabric: StockFabric) => void;
  full: boolean;
  max: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const fabric = list[index];
  const photo = fabric.image_url;
  const view: SheetView = photo ? wanted : "room";
  const on = selected.has(fabric.id);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const go = useCallback((d: number) => onIndex((index + d + list.length) % list.length), [index, list.length, onIndex]);

  // Lock page scroll, close on Escape, arrows move between fabrics.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  // Warm up the neighbours (in the picture being looked at) so swiping feels instant.
  useEffect(() => {
    for (const d of [1, -1, 2]) {
      const n = list[(index + d + list.length) % list.length];
      if (!n) continue;
      const src = view === "fabric" && n.image_url ? n.image_url : stockRoomUrl(base, n.code);
      new window.Image().src = src;
    }
  }, [base, index, list, view]);

  const strip = useMemo(() => {
    const from = Math.max(0, Math.min(index - 3, list.length - 7));
    return list.slice(from, from + 7).map((f, k) => ({ f, i: from + k }));
  }, [index, list]);

  const blocked = !on && full;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${fabric.code} 원단 보기`}>
      <style>{`@keyframes stockSheetUp{from{transform:translateY(100%)}to{transform:none}}@keyframes stockFade{from{opacity:0}to{opacity:1}}`}</style>
      <button
        type="button"
        aria-label="닫기"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-[rgba(30,28,25,.55)] [animation:stockFade_.2s_ease-out]"
      />
      <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100dvh-24px)] max-w-xl flex-col overflow-y-auto overscroll-contain rounded-t-[22px] bg-[var(--paper)] pb-[max(16px,env(safe-area-inset-bottom))] [animation:stockSheetUp_.28s_cubic-bezier(.2,.8,.2,1)]">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-[var(--paper)] px-4 pb-2 pt-3">
          <span className="text-[12.5px] font-semibold text-[var(--muted)]">
            {index + 1} / {list.length}
          </span>
          <span className="h-1.5 w-10 rounded-full bg-[var(--line)]" aria-hidden />
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[18px] text-[var(--navy2)] hover:bg-[var(--soft)]"
          >
            ✕
          </button>
        </div>

        <div
          className="relative mx-4 overflow-hidden rounded-[16px] bg-[var(--line)]"
          style={{ aspectRatio: "4 / 5", maxHeight: "min(58dvh, 560px)" }}
          onTouchStart={(e) => {
            touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }}
          onTouchEnd={(e) => {
            const t = touch.current;
            touch.current = null;
            if (!t) return;
            const dx = e.changedTouches[0].clientX - t.x;
            const dy = e.changedTouches[0].clientY - t.y;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
          }}
        >
          {view === "fabric" && photo ? (
            <Image
              key={`${fabric.code}-fabric`}
              src={photo}
              alt={`${fabric.code} 원단 사진`}
              fill
              unoptimized
              priority
              sizes="(max-width: 640px) 100vw, 560px"
              className="object-cover [animation:stockFade_.25s_ease-out]"
            />
          ) : (
            <Image
              key={`${fabric.code}-room`}
              src={stockRoomUrl(base, fabric.code)}
              alt={`${fabric.code} 원단을 씌운 소파가 있는 거실 연출 이미지`}
              fill
              unoptimized
              priority
              sizes="(max-width: 640px) 100vw, 560px"
              className="object-cover object-[50%_62%] [animation:stockFade_.25s_ease-out]"
            />
          )}
          {photo ? (
            <div className="absolute left-3 top-3 flex rounded-full bg-black/40 p-1 backdrop-blur-sm" role="group" aria-label="사진 고르기">
              {(
                [
                  ["room", "공간"],
                  ["fabric", "원단"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => onView(v)}
                  className={`rounded-full px-4 py-1.5 text-[13.5px] font-bold transition ${
                    view === v ? "bg-white text-[var(--ink)] shadow" : "text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <span className="absolute right-3 top-3 rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            {view === "fabric" ? "원단 사진" : "연출 이미지"}
          </span>
          {list.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label="이전 원단"
                className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-[20px] text-[var(--ink)] shadow"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label="다음 원단"
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-[20px] text-[var(--ink)] shadow"
              >
                ›
              </button>
            </>
          ) : null}
        </div>

        <div className="mx-5 mt-4 flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => onView(view === "fabric" ? "room" : "fabric")}
            disabled={!photo}
            aria-label={view === "fabric" ? "공간 사진 보기" : "원단 사진 크게 보기"}
            className="w-[58px] shrink-0"
          >
            <PinkedThumb base={base} code={fabric.code} clip={SMALL_CLIP} sizes="60px" />
          </button>
          <div className="min-w-0">
            <p className="text-[20px] font-extrabold tracking-wide">{fabric.code}</p>
            <p className="text-[13px] leading-5 text-[var(--navy2)]">{[fabric.composition, fabric.width].filter(Boolean).join(" · ")}</p>
          </div>
        </div>

        <div className="mx-5 mt-3.5 flex gap-2">
          {strip.map(({ f, i }) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onIndex(i)}
              aria-label={`${f.code} 보기`}
              aria-current={i === index}
              className="w-[calc((100%-48px)/7)] shrink-0"
            >
              <PinkedThumb base={base} code={f.code} clip={SMALL_CLIP} sizes="48px" />
              <span className={`mx-auto mt-1 block h-[3px] w-3/4 rounded-full ${i === index ? "bg-[var(--navy)]" : "bg-transparent"}`} />
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={blocked}
          aria-pressed={on}
          onClick={() => onToggle(fabric)}
          className={`mx-5 mt-4 rounded-2xl py-4 text-[16px] font-bold transition ${
            on
              ? "bg-[var(--navy)] text-white"
              : blocked
                ? "cursor-not-allowed bg-[var(--line)] text-[var(--navy2)]"
                : "border-2 border-[var(--navy)] bg-white text-[var(--navy)]"
          }`}
        >
          {on ? "✓ 담았어요" : blocked ? `한 번에 ${max}개까지 담을 수 있어요` : "샘플 담기"}
        </button>
        <p className="mt-2.5 px-5 text-center text-[12px] text-[var(--muted)]">
          {view === "fabric" ? "원단 사진이에요 · 옆으로 넘겨 다른 원단도 보세요" : "같은 거실에서 소파 원단만 바꿨어요 · 옆으로 넘겨 보세요"}
        </p>
      </div>
    </div>
  );
}
