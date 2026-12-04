"use client";

// The week's spaces in one frame: buttons on the photo switch between them (swipe works too), so the page stays short.
import Image from "next/image";
import { useRef, useState } from "react";
import type { LookSpace } from "@/lib/looks";

export default function SpaceViewer({ spaces }: { spaces: LookSpace[] }) {
  const [cur, setCur] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  if (!spaces.length) return null;
  const space = spaces[cur];
  const go = (d: number) => setCur((i) => (i + d + spaces.length) % spaces.length);

  return (
    <section className="pt-14" aria-labelledby="look-space-title">
      <p className="inline-flex rounded-full bg-[var(--navy)] px-3 py-1 text-[11px] font-semibold tracking-[.16em] text-white">
        {String(cur + 1).padStart(2, "0")} · {space.tag}
      </p>
      <h2 id="look-space-title" className="mt-3 text-[26px] font-extrabold tracking-[-0.02em]">
        {space.title}
      </h2>

      <div
        className="relative mt-4 aspect-[4/5] overflow-hidden rounded-[22px] bg-[var(--line)]"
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
        {/* all photos sit in the frame so switching is instant; only the chosen one shows */}
        {spaces.map((s, i) => (
          <Image
            key={s.image}
            src={s.image}
            alt={i === cur ? s.alt : ""}
            aria-hidden={i !== cur}
            fill
            sizes="(max-width: 640px) 100vw, 536px"
            className={`object-cover transition-opacity duration-300 ${i === cur ? "opacity-100" : "opacity-0"}`}
          />
        ))}

        {spaces.length > 1 ? (
          <div className="absolute inset-x-3 top-3 flex rounded-full bg-black/40 p-1 backdrop-blur-sm" role="group" aria-label="공간 고르기">
            {spaces.map((s, i) => (
              <button
                key={s.image}
                type="button"
                aria-pressed={i === cur}
                aria-label={s.title}
                onClick={() => setCur(i)}
                className={`min-w-0 flex-1 whitespace-nowrap rounded-full px-1 py-1.5 text-[13px] font-bold transition ${
                  i === cur ? "bg-white text-[var(--ink)] shadow" : "text-white"
                }`}
              >
                {s.short || s.title}
              </button>
            ))}
          </div>
        ) : null}

        <span className="absolute bottom-3 right-3 rounded-full bg-black/35 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          연출 이미지
        </span>
      </div>
      <p className="mt-2.5 text-center text-[12px] text-[var(--muted)]">
        위 버튼을 누르거나 옆으로 넘겨 {spaces.length}곳을 모두 보세요
      </p>
    </section>
  );
}
