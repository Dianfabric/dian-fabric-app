"use client";
import { useState, useCallback, useEffect, useRef } from "react";
import ImageLightbox from "@/components/ImageLightbox";
import ImageCropSelector, { type CroppedRegion } from "@/components/ImageCropSelector";
import SearchComparisonView, { type GeminiInfo } from "@/components/SearchComparisonView";
import QuickViewPanel from "@/components/QuickViewPanel";
import type { Fabric, SearchResult } from "@/lib/types";
import { COLOR_NAMES } from "@/lib/color-names";
import { shrinkImage } from "@/lib/shrink-image";

const FETCH_COUNT = 50;   // 텍스트 검색용
const IMAGE_FETCH_COUNT = 100; // 이미지 검색: 후보 100개 → Gemini 랭킹
const CACHE_KEY = "dian-search-cache";
// v4 파이프라인(기본): 서버측 DINOv2(fp16) 임베딩 + LAB 색상 + 소프트 스코어링.
// 브라우저 모델 다운로드 없음. 비상시 NEXT_PUBLIC_SEARCH_V4=0 으로 끄면 기존 브라우저 q8 경로로 되돌아간다.
const USE_V4 = process.env.NEXT_PUBLIC_SEARCH_V4 !== "0";
// 외부 AI(Gemini)의 사진 분석·재정렬은 기본으로 끈다. 켜져 있지 않으면 부르지도 기다리지도 않는다.
// 다시 쓰려면 NEXT_PUBLIC_SEARCH_AI=1 로 빌드한다. (원단 등록 분류 등 다른 기능의 Gemini 사용과는 무관)
const USE_AI = process.env.NEXT_PUBLIC_SEARCH_AI === "1";
const V4_RERANK_TOP = 20;
const ANALYZE_WAIT_MS = 12000; // 정밀 정렬 단계에서 사진 분석을 기다리는 최대 시간

type V4Features = {
  full: { cls: number[] };
  crop?: { mean: number[] };
  scales?: { scale: number; full: { cls: number[] }; crop: { mean: number[] } }[]; // 2x2 / 3x3 mosaics for zoom invariance
  color?: { wb: { lab: number[]; pct: number }[]; raw: { lab: number[]; pct: number }[] };
};

interface SearchGroup {
  id: string;
  type: "image" | "text";
  label: string;
  preview?: string;
  results: SearchResult[];        // 모든 매칭 결과 (정렬됨)
  activeIndex: number;            // 현재 가운데 표시 중인 인덱스
  geminiInfo?: GeminiInfo;        // 좌측 AI 분석 박스용
  // v4: 색상 칩으로 재검색할 때 필요한 컨텍스트
  v4?: { features: V4Features; queryBase64: string; hints: { patternDetail?: string; fabricType?: string; colorNames?: { name: string; pct: number }[] }; aiDown?: boolean };
  userColor?: string | null;      // 사용자가 고른 색상 (null = 사진 색 사용)
  colorBusy?: boolean;
  refining?: boolean;             // 첫 결과를 보여준 뒤 뒤에서 순서를 다듬는 중
  touched?: boolean;              // 사용자가 결과를 보기 시작함 → 순서를 자동으로 바꾸지 않는다
  pending?: SearchResult[];       // 다듬은 순서 (사용자가 누르면 적용)
  dismissed?: string[];           // 사용자가 뺀 원단은 새 순서에도 넣지 않는다
  loading: boolean;
  error?: string;
}

function loadCachedGroups(): SearchGroup[] {
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (!cached) return [];
    // 이전 캐시(visible/waitlist) 호환 처리
    const groups = JSON.parse(cached) as Array<SearchGroup & { visible?: SearchResult[]; waitlist?: SearchResult[] }>;
    return groups.map(g => {
      if (Array.isArray(g.results)) return { ...g, loading: false, refining: false, colorBusy: false } as SearchGroup;
      const merged = [...(g.visible || []), ...(g.waitlist || [])];
      return { ...g, results: merged, activeIndex: 0, loading: false } as SearchGroup;
    });
  } catch { return []; }
}

export default function SearchPage() {
  const [searchGroups, setSearchGroups] = useState<SearchGroup[]>(() => {
    if (typeof window !== "undefined") return loadCachedGroups();
    return [];
  });
  const isInitial = useRef(true);
  // 그룹별 검색 번호: 색상을 바꿔 다시 찾으면 앞선 검색의 늦은 결과를 버린다
  const searchRev = useRef(new Map<string, number>());
  const scalesByGroup = useRef(new Map<string, Promise<V4Features["scales"]>>());

  // 검색 페이지가 열리면 서버 모델을 미리 깨운다 (콜드스타트 대기 단축)
  useEffect(() => { if (USE_V4) fetch("/api/embed").catch(() => {}); }, []);

  // 검색 결과 변경 시 sessionStorage에 저장
  useEffect(() => {
    if (isInitial.current) { isInitial.current = false; return; }
    const toCache = searchGroups.filter(g => !g.loading && !g.error && g.results.length > 0);
    if (toCache.length > 0) {
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(toCache)); } catch {}
    } else {
      sessionStorage.removeItem(CACHE_KEY);
    }
  }, [searchGroups]);
  const [textQuery, setTextQuery] = useState("");
  const [isTextSearching, setIsTextSearching] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [lightbox, setLightbox] = useState<{
    images: { src: string; name: string; colorCode?: string; similarity?: number; patternDetail?: string; fabricType?: string; price?: number }[];
    index: number;
  } | null>(null);
  const [cropModal, setCropModal] = useState<{
    imageUrl: string;
    file: File;
  } | null>(null);
  const [quickViewFabric, setQuickViewFabric] = useState<SearchResult | null>(null);

  // 라이트박스 열기 (group의 모든 결과 + 업로드 원본을 묶어서 큐로)
  const openLightbox = useCallback((group: SearchGroup, fabricIndex: number) => {
    const images: { src: string; name: string; colorCode?: string; similarity?: number; patternDetail?: string; fabricType?: string; price?: number }[] = [];

    if (group.preview) {
      images.push({ src: group.preview, name: "업로드 원본" });
    }

    group.results.forEach((fabric) => {
      images.push({
        src: fabric.image_url || "",
        name: fabric.name,
        colorCode: fabric.color_code,
        similarity: fabric.similarity,
        patternDetail: fabric.pattern_detail || undefined,
        fabricType: fabric.fabric_type || undefined,
        price: fabric.price_per_yard || undefined,
      });
    });

    const actualIndex = group.preview ? fabricIndex + 1 : fabricIndex;
    setLightbox({ images, index: actualIndex });
  }, []);

  // X 버튼 / Delete 키: 해당 원단을 results에서 제거 → 다음 원단 자동 활성화
  const dismissFabric = useCallback((groupId: string, fabricId: string) => {
    setSearchGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const idx = g.results.findIndex((f) => f.id === fabricId);
        if (idx === -1) return g;

        const newResults = g.results.filter((_, i) => i !== idx);
        let newActive = g.activeIndex;
        if (idx < g.activeIndex) newActive = g.activeIndex - 1;
        else if (idx === g.activeIndex) newActive = Math.min(g.activeIndex, newResults.length - 1);
        if (newActive < 0) newActive = 0;

        return { ...g, results: newResults, activeIndex: newActive, touched: true, dismissed: [...(g.dismissed || []), fabricId] };
      })
    );
  }, []);

  // 활성 인덱스 변경 (카드 클릭 / 화살표 키)
  const setActiveIndex = useCallback((groupId: string, idx: number) => {
    setSearchGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, activeIndex: idx, touched: true } : g))
    );
  }, []);

  const markTouched = useCallback((groupId: string) => {
    setSearchGroups((prev) => prev.some((g) => g.id === groupId && !g.touched)
      ? prev.map((g) => (g.id === groupId ? { ...g, touched: true } : g)) : prev);
  }, []);

  // 다듬은 순서 적용: 1위부터 보여준다
  const applyPending = useCallback((groupId: string) => {
    setSearchGroups((prev) => prev.map((g) => (g.id === groupId && g.pending
      ? { ...g, results: g.pending.filter((r) => !g.dismissed?.includes(r.id)), pending: undefined, activeIndex: 0 } : g)));
  }, []);

  // 뒤에서 끝난 정밀 정렬을 반영한다. 보고 있던 원단은 화면에 그대로 두고 목록 순서만 바꾸며,
  // 사용자가 이미 결과를 넘겨 보고 있으면 목록도 건드리지 않고 버튼으로 알린다.
  const finishRefine = useCallback((groupId: string, refined: SearchResult[] | null, extra: Partial<SearchGroup> = {}) => {
    setSearchGroups((prev) => prev.map((g) => {
      if (g.id !== groupId) return g;
      const next = { ...g, ...extra, refining: false };
      if (!refined?.length) return next;
      const list = refined.filter((r) => !g.dismissed?.includes(r.id));
      const viewing = g.results[g.activeIndex];
      const changed = list.slice(0, V4_RERANK_TOP).some((r, i) => r.id !== g.results[i]?.id);
      if (!changed) return next;
      const at = viewing ? list.findIndex((r) => r.id === viewing.id) : 0;
      if (g.touched || at < 0) return { ...next, pending: list };
      return { ...next, results: list, activeIndex: at, pending: at === 0 ? undefined : list };
    }));
  }, []);

  // 🎨 퀵뷰 버튼 클릭 시 — 현재 활성 카드의 퀵뷰 열기
  const openQuickViewForActive = useCallback((groupId: string) => {
    setSearchGroups((prev) => {
      const g = prev.find((x) => x.id === groupId);
      const target = g?.results[g.activeIndex];
      if (target) setQuickViewFabric(target);
      return prev;
    });
  }, []);

  // CLIP 검색 — 텍스트 검색 전용 (DINOv2는 텍스트 인코더 없음)
  const searchWithEmbedding = async (
    embedding: number[],
    fabricType?: string,
    patternDetail?: string,
    dominantColor?: string,
    rgb?: number[] | { rgb: number[]; pct: number }[],
    matchCount?: number,
    colorNames?: { name: string; pct: number }[],
  ): Promise<{ results: SearchResult[]; detectedCategory?: string; filteredCount?: number }> => {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embedding,
        matchThreshold: 1.5,
        colorNames,
        matchCount: matchCount || FETCH_COUNT,
        fabricType,
        patternDetail,
        dominantColor,
        rgb,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "검색 실패");
    return { results: data.results || [], detectedCategory: data.detectedCategory, filteredCount: data.filteredCount };
  };

  // DINOv2 검색 — 이미지 검색 전용 (텍스쳐 매칭 정확도 ↑)
  const searchWithDinoEmbedding = async (
    embedding: number[],
    fabricType?: string,
    patternDetail?: string,
    dominantColor?: string,
    rgb?: number[] | { rgb: number[]; pct: number }[],
    matchCount?: number,
    colorNames?: { name: string; pct: number }[],
  ): Promise<{ results: SearchResult[]; detectedCategory?: string; filteredCount?: number }> => {
    const res = await fetch("/api/search-dino", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embedding,
        matchThreshold: 1.5,
        colorNames,
        matchCount: matchCount || FETCH_COUNT,
        fabricType,
        patternDetail,
        dominantColor,
        rgb,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "검색 실패");
    return { results: data.results || [], detectedCategory: data.detectedCategory, filteredCount: data.filteredCount };
  };

  // ── v4: 서버 임베딩 → 소프트 스코어 검색 → Gemini 개별 이미지 재랭킹 ──
  const embedOnServer = async (file: File): Promise<V4Features> => {
    setStatusMessage("사진의 색과 질감을 읽는 중...");
    const form = new FormData();
    form.append("image", file);
    form.append("variants", "full,crop");
    const res = await fetch("/api/embed", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "임베딩 생성 실패");
    return { full: { cls: data.full.cls }, crop: data.crop && { mean: data.crop.mean }, color: data.color };
  };

  // 확대 촬영 보정용 임베딩 (2단계). 실패하면 첫 결과를 그대로 쓴다.
  const embedScalesOnServer = async (file: File): Promise<V4Features["scales"]> => {
    try {
      const form = new FormData();
      form.append("image", file);
      form.append("variants", "scales");
      const res = await fetch("/api/embed", { method: "POST", body: form });
      return res.ok ? (await res.json()).scales : undefined;
    } catch { return undefined; }
  };

  const searchV4 = async (
    features: V4Features,
    hints: { patternDetail?: string; fabricType?: string; colorNames?: { name: string; pct: number }[]; userColor?: string | null },
    matchCount: number,
  ): Promise<{ results: SearchResult[]; engine?: "texture" | "vector" }> => {
    const res = await fetch("/api/search-v4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...features, hints, matchCount }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "검색 실패");
    return { results: data.results || [], engine: data.engine };
  };

  const rankV4 = async (queryBase64: string, candidates: SearchResult[]): Promise<SearchResult[]> => {
    if (!USE_AI) return candidates;
    try {
      const top = candidates.slice(0, V4_RERANK_TOP);
      const res = await fetch("/api/rank-v4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queryImageBase64: queryBase64, candidates: top.map((c) => ({ id: c.id, image_url: c.image_url || "" })) }),
      });
      if (!res.ok) return candidates;
      const data = await res.json();
      const ranked: { id: string; score: number }[] = data.ranked || [];
      if (ranked.length === 0) return candidates;
      const idMap = new Map(top.map((c) => [c.id, c]));
      const reordered: SearchResult[] = [];
      for (const r of ranked) { const f = idMap.get(r.id); if (f) reordered.push(f); }
      for (const c of top) if (!reordered.includes(c)) reordered.push(c);
      return [...reordered, ...candidates.slice(V4_RERANK_TOP)];
    } catch {
      return candidates;
    }
  };

  // v4: 사용자가 색상 칩을 고르면 그 그룹만 그 색상으로 재검색 → 결과를 먼저 보여주고 재랭킹은 뒤에서
  const changeGroupColor = useCallback(async (group: SearchGroup, color: string | null) => {
    const ctx = group.v4;
    if (!ctx) return;
    const groupId = group.id;
    const rev = (searchRev.current.get(groupId) ?? 0) + 1;
    searchRev.current.set(groupId, rev);
    const isCurrent = () => searchRev.current.get(groupId) === rev;
    setSearchGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, userColor: color, colorBusy: true, refining: false, pending: undefined } : g)));
    try {
      const scales = ctx.features.scales ?? await scalesByGroup.current.get(groupId);
      const features = { ...ctx.features, scales };
      const { results } = await searchV4(features, { ...ctx.hints, userColor: color }, IMAGE_FETCH_COUNT);
      if (!isCurrent()) return;
      const rerank = USE_AI && !ctx.aiDown && results.length > 5;
      setSearchGroups((prev) => prev.map((g) => (g.id === groupId
        ? { ...g, results: results.filter((r) => !g.dismissed?.includes(r.id)), v4: { ...ctx, features }, activeIndex: 0, touched: false, colorBusy: false, refining: rerank } : g)));
      if (!rerank) return;
      const ranked = await rankV4(ctx.queryBase64, results);
      if (isCurrent()) finishRefine(groupId, ranked);
    } catch (e) {
      console.warn("colour re-search failed", e);
      if (isCurrent()) setSearchGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, colorBusy: false } : g)));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gemini 다중 원단 분석
  type GeminiFabric = {
    location: string;
    fabricType: string;
    patternDetail: string | null;
    colors: { color: string; pct: number }[];
    confidence: number;
  };

  const analyzeWithGemini = async (file: File, onUnavailable?: () => void): Promise<GeminiFabric[]> => {
    if (!USE_AI) return [];
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await fetch("/api/analyze-image", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        // 결제·키 문제면 재랭킹도 반드시 실패하므로 부르지 않는다
        const err = await res.json().catch(() => null);
        if (err?.code === "AI_UNAVAILABLE" && (err.reason === "billing" || err.reason === "auth")) onUnavailable?.();
        return [];
      }
      const data = await res.json();
      if (data.fabrics && Array.isArray(data.fabrics)) {
        return data.fabrics.map((f: { location?: string; fabric_type?: string; pattern_detail?: string | null; colors?: { color: string; pct: number }[]; confidence?: number }) => ({
          location: f.location || "기타",
          fabricType: f.fabric_type || "무지",
          patternDetail: f.pattern_detail || null,
          colors: f.colors || [],
          confidence: f.confidence || 50,
        }));
      }
      return [];
    } catch {
      return [];
    }
  };

  // 파일을 base64로 변환
  const fileToBase64 = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        resolve(result.split(",")[1]); // data:...;base64, 제거
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // Gemini 최종 랭킹 호출
  const rankWithGemini = async (
    queryBase64: string,
    queryMimeType: string,
    candidates: SearchResult[],
  ): Promise<SearchResult[]> => {
    if (!USE_AI) return candidates;
    try {
      const candidateUrls = candidates.map((c) => c.image_url || "");
      const candidateIds = candidates.map((c) => c.id);

      const res = await fetch("/api/rank-fabrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queryImageBase64: queryBase64,
          queryMimeType,
          candidateUrls,
          candidateIds,
        }),
      });

      if (!res.ok) return candidates; // fallback: 기존 순서

      const data = await res.json();
      const rankedIds: string[] = data.rankedIds || [];

      if (rankedIds.length === 0) return candidates;

      // ID 기반으로 재정렬
      const idMap = new Map(candidates.map((c) => [c.id, c]));
      const ranked: SearchResult[] = [];
      for (const id of rankedIds) {
        const fabric = idMap.get(id);
        if (fabric) ranked.push(fabric);
      }
      // Gemini가 빠뜨린 것들은 뒤에 추가
      for (const c of candidates) {
        if (!rankedIds.includes(c.id)) ranked.push(c);
      }
      return ranked;
    } catch {
      return candidates; // 에러 시 기존 순서 유지
    }
  };

  // v4 검색: ① 임베딩 → 벡터 검색 결과를 바로 표시 ② 사진 분석·확대 보정·AI 재랭킹은 뒤에서 반영
  // 첫 결과를 표시했으면 true. false면 기존(브라우저 모델) 경로로 넘어간다.
  const searchProgressive = async (file: File, groupId: string): Promise<boolean> => {
    let aiDown = !USE_AI;
    const analysis = analyzeWithGemini(file, () => { aiDown = true; });
    let features: V4Features, first: SearchResult[], final: boolean;
    try {
      features = await embedOnServer(file);
      setStatusMessage("비슷한 원단을 찾는 중...");
      const found = await searchV4(features, {}, IMAGE_FETCH_COUNT);
      first = found.results;
      // 학습한 질감 색인으로 찾은 결과는 그대로 최종 순서다. 확대 보정은 예전(벡터) 검색에만 필요하다.
      final = found.engine === "texture" && !USE_AI;
    } catch (e) {
      console.warn("v4 search failed, falling back to the browser model", e);
      return false;
    }
    const queryBase64 = await fileToBase64(file);
    searchRev.current.set(groupId, 1);
    const isCurrent = () => searchRev.current.get(groupId) === 1;
    const scalesPromise = final ? Promise.resolve(undefined) : embedScalesOnServer(file);
    scalesByGroup.current.set(groupId, scalesPromise);
    setSearchGroups((prev) => prev.map((g) => (g.id === groupId ? {
      ...g, label: "사진과 비슷한 원단", results: first, activeIndex: 0, loading: false, refining: !final,
      v4: { features, queryBase64, hints: {} }, userColor: null,
    } : g)));
    setStatusMessage("");
    if (final) return true;

    // ② 뒤에서 다듬기 — 어느 단계가 실패해도 첫 결과는 그대로 남는다
    try {
      const [scales, fabrics] = await Promise.all([
        scalesPromise,
        Promise.race([analysis, new Promise<GeminiFabric[]>((r) => setTimeout(() => r([]), ANALYZE_WAIT_MS))]),
      ]);
      const full = { ...features, scales };
      const refineOne = async (fab: GeminiFabric | undefined) => {
        const useFilter = !!fab && fab.confidence >= 60;
        const hints = {
          patternDetail: useFilter ? fab.patternDetail || undefined : undefined,
          fabricType: useFilter ? fab.fabricType : undefined,
          colorNames: fab?.colors.length ? fab.colors.map((c) => ({ name: c.color, pct: c.pct })) : undefined,
        };
        const extra: Partial<SearchGroup> = { v4: { features: full, queryBase64, hints, aiDown } };
        if (fab) {
          extra.label = [fab.location, fab.patternDetail || fab.fabricType, fab.colors[0]?.color].filter(Boolean).join(" · ");
          extra.geminiInfo = { location: fab.location, patternDetail: fab.patternDetail, fabricType: fab.fabricType, colors: fab.colors, confidence: fab.confidence };
        }
        const { results } = await searchV4(full, hints, IMAGE_FETCH_COUNT);
        return { results: aiDown || results.length <= 5 ? results : await rankV4(queryBase64, results), extra };
      };
      const main = await refineOne(fabrics[0]);
      if (isCurrent()) finishRefine(groupId, main.results, main.extra);
      // 사진에 원단이 여러 개면 나머지는 아래에 따로 추가
      for (const fab of fabrics.slice(1)) {
        const r = await refineOne(fab);
        setSearchGroups((prev) => {
          const at = prev.findIndex((g) => g.id === groupId);
          if (at < 0) return prev;
          const group: SearchGroup = { ...prev[at], geminiInfo: undefined, ...r.extra, id: `${groupId}-${fab.location}-${Math.random().toString(36).slice(2)}`, label: r.extra.label || prev[at].label, results: r.results, activeIndex: 0, pending: undefined, dismissed: undefined, touched: false, refining: false, userColor: null };
          return [...prev.slice(0, at + 1), group, ...prev.slice(at + 1)];
        });
      }
    } catch (e) {
      console.warn("refine step failed, keeping the first results", e);
      if (isCurrent()) finishRefine(groupId, null);
    }
    return true;
  };

  const handleImageSearch = useCallback(async (original: File, groupIds: string[]) => {
    const file = await shrinkImage(original);
    try {
      if (USE_V4 && await searchProgressive(file, groupIds[0])) return;

      // ── 비상 경로: 서버 임베딩/검색이 안 될 때 브라우저 모델로 검색 ──
      setStatusMessage("사진을 분석하는 중...");
      const [geminiFabrics, queryBase64, embedding, imageColors] = await Promise.all([
        analyzeWithGemini(file),
        fileToBase64(file),
        import("@/lib/dino-client").then(({ getDinoEmbedding }) =>
          getDinoEmbedding(file, (status) => {
            if (status.status === "loading") setStatusMessage(status.message);
          })
        ),
        import("@/lib/extract-rgb").then(({ extractImageColors }) => extractImageColors(file)).catch(() => undefined),
      ]);

      // Gemini가 여러 원단을 감지한 경우 → 각각 별도 검색 그룹 생성
      // Gemini 실패 시 RGB 색상만으로도 검색 (fallback)
      const geminiOk = geminiFabrics.length > 0;
      const fabricsToSearch = geminiOk
        ? geminiFabrics
        : [{ location: "원단", fabricType: "", patternDetail: null as string | null, colors: [] as { color: string; pct: number }[], confidence: 0 }];
      const preview = URL.createObjectURL(file);

      // 기존 placeholder 그룹 제거
      setSearchGroups((prev) => prev.filter((g) => !groupIds.includes(g.id)));

      // 각 감지된 원단별로 그룹 생성 + 검색
      const newGroups: SearchGroup[] = [];
      for (let i = 0; i < fabricsToSearch.length; i++) {
        const fab = fabricsToSearch[i];
        const useFilter = fab.confidence >= 60;

        const detectedParts: string[] = [fab.location];
        if (fab.patternDetail) detectedParts.push(fab.patternDetail);
        else if (fab.fabricType) detectedParts.push(fab.fabricType);
        if (fab.colors.length > 0) detectedParts.push(fab.colors[0].color);
        const label = geminiOk
          ? detectedParts.join(" · ")
          : "사진과 비슷한 원단";

        // STEP 1: DINOv2+RGB로 100개 후보 추출
        setStatusMessage(`${fab.location} 원단 후보 추출 중... (${i + 1}/${fabricsToSearch.length})`);

        // Gemini 색상명 비율을 검색에 전달
        const geminiColorNames = fab.colors.length > 0
          ? fab.colors.map(c => ({ name: c.color, pct: c.pct }))
          : undefined;

        let finalResults: SearchResult[];
          const { results: dinoResults } = await searchWithDinoEmbedding(
            embedding,
            useFilter ? fab.fabricType : undefined,       // Gemini → 패턴만
            useFilter ? fab.patternDetail || undefined : undefined,
            undefined,                                     // 색상은 RGB가 담당
            imageColors,                                   // RGB 클러스터로 색상 필터+정렬
            IMAGE_FETCH_COUNT, // 100개
            geminiColorNames,                              // Gemini 색상명 비율 매칭
          );

          // STEP 2: Gemini 최종 랭킹 (15개 초과면 GPT-4o 그리드 랭킹)
          if (dinoResults.length > 15) {
            if (USE_AI) setStatusMessage(`${fab.location} AI 최종 비교 중... (${i + 1}/${fabricsToSearch.length})`);
            finalResults = await rankWithGemini(queryBase64, file.type || "image/jpeg", dinoResults);
          } else {
            finalResults = dinoResults;
          }

        newGroups.push({
          id: `img-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}`,
          type: "image",
          label,
          preview: i === 0 ? preview : preview,
          results: finalResults,
          activeIndex: 0,
          geminiInfo: geminiOk ? {
            location: fab.location,
            patternDetail: fab.patternDetail,
            fabricType: fab.fabricType,
            colors: fab.colors,
            confidence: fab.confidence,
          } : undefined,
          loading: false,
        });
      }

      setSearchGroups((prev) => [...newGroups, ...prev]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "검색 실패";
      setSearchGroups((prev) =>
        prev.map((g) =>
          groupIds.includes(g.id) ? { ...g, error: msg, loading: false } : g
        )
      );
    }
    setStatusMessage("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 크롭 영역 선택 완료 → 각 영역별로 검색 시작
  const handleCropComplete = useCallback(
    (regions: CroppedRegion[]) => {
      setCropModal(null);
      regions.forEach((region) => {
        const placeholderId = `img-ph-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        setSearchGroups((prev) => [{
          id: placeholderId,
          type: "image" as const,
          label: "비슷한 원단을 찾는 중...",
          preview: region.preview,
          results: [],
          activeIndex: 0,
          loading: true,
        }, ...prev]);
        handleImageSearch(region.file, [placeholderId]);
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [handleImageSearch]
  );

  // 전체 이미지로 검색 (크롭 없이)
  const handleSearchFullImage = useCallback(() => {
    if (!cropModal) return;
    const file = cropModal.file;
    setCropModal(null);

    const placeholderId = `img-ph-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setSearchGroups((prev) => [{
      id: placeholderId,
      type: "image" as const,
      label: "비슷한 원단을 찾는 중...",
      preview: URL.createObjectURL(file),
      results: [],
      activeIndex: 0,
      loading: true,
    }, ...prev]);
    window.scrollTo({ top: 0, behavior: "smooth" });
    handleImageSearch(file, [placeholderId]);
  }, [cropModal, handleImageSearch]);

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((f) =>
        f.type.startsWith("image/")
      );
      if (imageFiles.length === 0) return;

      // 첫 번째 이미지 → 크롭 모달 열기
      const file = imageFiles[0];
      setCropModal({
        imageUrl: URL.createObjectURL(file),
        file,
      });
    },
    []
  );

  // Ctrl+V 클립보드 이미지 붙여넣기
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        handleFiles(imageFiles);
      }
    };
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [handleFiles]);

  const handleTextSearch = useCallback(async () => {
    if (!textQuery.trim()) return;
    setIsTextSearching(true);

    const groupId = `txt-${Date.now()}`;
    const query = textQuery.trim();

    // 텍스트에서 색상/패턴/타입 파싱
    const COLOR_MAP: Record<string, string> = {
      "파란": "블루", "파랑": "블루", "파란색": "블루", "블루": "블루", "청": "블루",
      "빨간": "레드", "빨강": "레드", "빨간색": "레드", "레드": "레드",
      "노란": "옐로우", "노랑": "옐로우", "노란색": "옐로우", "옐로우": "옐로우",
      "초록": "그린", "초록색": "그린", "녹색": "그린", "그린": "그린",
      "분홍": "핑크", "분홍색": "핑크", "핑크": "핑크",
      "보라": "퍼플", "보라색": "퍼플", "퍼플": "퍼플",
      "주황": "오렌지", "주황색": "오렌지", "오렌지": "오렌지",
      "하늘": "블루", "하늘색": "블루",
      "검정": "블랙", "검은": "블랙", "검정색": "블랙", "블랙": "블랙",
      "흰": "아이보리", "흰색": "아이보리", "화이트": "아이보리", "아이보리": "아이보리",
      "베이지": "베이지", "크림": "베이지",
      "갈색": "브라운", "브라운": "브라운",
      "회색": "그레이", "그레이": "그레이", "회": "그레이",
      "차콜": "차콜", "진회색": "차콜",
      "네이비": "네이비", "남색": "네이비",
      "민트": "민트", "민트색": "민트",
    };
    const PATTERN_MAP: Record<string, string> = {
      "하운드투스": "하운드투스", "체크": "체크", "스트라이프": "스트라이프",
      "헤링본": "헤링본", "부클": "부클", "추상": "추상",
      "식물": "식물", "동물": "동물", "자연": "자연", "큰패턴": "큰패턴",
      "줄무늬": "스트라이프", "격자": "체크", "꽃": "식물", "플로럴": "식물",
    };
    const TYPE_MAP: Record<string, string> = {
      "무지": "무지", "벨벳": "벨벳", "스웨이드": "스웨이드",
      "인조가죽": "인조가죽", "가죽": "인조가죽", "자카드": "자카드",
      "린넨": "린넨", "면": "면", "울": "울", "시어": "시어",
    };

    let detectedColor: string | undefined;
    let detectedPattern: string | undefined;
    let detectedType: string | undefined;

    for (const [keyword, value] of Object.entries(COLOR_MAP)) {
      if (query.includes(keyword)) { detectedColor = value; break; }
    }
    for (const [keyword, value] of Object.entries(PATTERN_MAP)) {
      if (query.includes(keyword)) { detectedPattern = value; break; }
    }
    for (const [keyword, value] of Object.entries(TYPE_MAP)) {
      if (query.includes(keyword)) { detectedType = value; break; }
    }

    const newGroup: SearchGroup = {
      id: groupId,
      type: "text",
      label: query,
      results: [],
      activeIndex: 0,
      loading: true,
    };
    setSearchGroups((prev) => [...prev, newGroup]);
    setTextQuery("");

    try {
      // 1) 원단명/색번호 직접 검색 — CLIP 로딩 없이 즉시 결과 (SUNDEW 등)
      setStatusMessage("원단명 검색 중...");
      const directRes = await fetch(
        `/api/search?search=${encodeURIComponent(query)}&limit=${FETCH_COUNT}`
      );
      if (directRes.ok) {
        const directData = await directRes.json();
        const directResults: SearchResult[] = (directData.fabrics || []).map(
          (f: Fabric) => ({ ...f, similarity: 1 })
        );
        if (directResults.length > 0) {
          setSearchGroups((prev) =>
            prev.map((g) =>
              g.id === groupId
                ? { ...g, results: directResults, activeIndex: 0, loading: false }
                : g
            )
          );
          setStatusMessage("");
          setIsTextSearching(false);
          return;
        }
      }

      // 2) 직접 검색 결과 없음 → CLIP 임베딩 검색 (기존 경로)
      setStatusMessage("텍스트 AI 모델 준비 중...");
      const { getClipTextEmbedding } = await import("@/lib/clip-client");
      const embedding = await getClipTextEmbedding(newGroup.label, (status) => {
        if (status.status === "loading") setStatusMessage(status.message);
      });

      setStatusMessage("유사 원단 검색 중...");
      const { results: allResults } = await searchWithEmbedding(
        embedding,
        detectedPattern ? undefined : detectedType,
        detectedPattern || undefined,
        detectedColor,
      );

      setSearchGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                results: allResults,
                activeIndex: 0,
                loading: false,
              }
            : g
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "검색 실패";
      setSearchGroups((prev) =>
        prev.map((g) =>
          g.id === groupId ? { ...g, error: msg, loading: false } : g
        )
      );
    }
    setStatusMessage("");
    setIsTextSearching(false);
  }, [textQuery]);

  const removeGroup = useCallback((id: string) => {
    setSearchGroups((prev) => prev.filter((g) => g.id !== id));
  }, []);

  const hasResults = searchGroups.length > 0;

  return (
    <div className="pt-14 pb-20 px-6">
      {lightbox && (
        <ImageLightbox
          images={lightbox.images}
          currentIndex={Math.max(0, lightbox.index)}
          onClose={() => setLightbox(null)}
        />
      )}
      {cropModal && (
        <ImageCropSelector
          imageUrl={cropModal.imageUrl}
          originalFile={cropModal.file}
          onComplete={handleCropComplete}
          onSearchFullImage={handleSearchFullImage}
          onCancel={() => setCropModal(null)}
        />
      )}
      {/* 퀵뷰 슬라이드 패널 — Designtex 스타일 */}
      <QuickViewPanel
        fabric={quickViewFabric}
        onClose={() => setQuickViewFabric(null)}
      />
      <div className="max-w-[1200px] mx-auto">
        {/* Header */}
        <div className={`text-center mb-10 ${hasResults ? "hidden sm:block" : ""}`}>
          <h1 className="text-3xl font-extrabold tracking-tight mb-3">
            사진으로 비슷한 원단 찾기
          </h1>
          <p className="text-gray-400 text-[15px]">
            색·무늬·질감이 비슷한 원단을 보여드려요
          </p>
          <p className="text-gray-400 text-[13px] mt-1.5">
            📸 원단이 크고 또렷하게 나온 사진일수록 더 비슷한 원단이 나와요
          </p>
        </div>

        {/* 검색 입력 영역 */}
        <div className={`max-w-[680px] mx-auto space-y-4 ${hasResults ? "mb-6 sm:mb-12" : "mb-12"}`}>
          {/* 텍스트 검색 */}
          <div className="flex gap-3">
            <input
              type="text"
              value={textQuery}
              onChange={(e) => setTextQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleTextSearch()}
              placeholder="예: 노란색 하운드투스 패턴, 파란 벨벳 무지..."
              disabled={isTextSearching}
              className="flex-1 h-12 px-5 rounded-2xl border border-gray-200 text-sm focus:outline-none focus:border-[#1E2A3A] transition-colors"
            />
            <button
              onClick={handleTextSearch}
              disabled={!textQuery.trim() || isTextSearching}
              className="px-6 h-12 rounded-2xl bg-gradient-gold text-white text-sm font-semibold disabled:opacity-50 hover:shadow-lg transition-all"
            >
              검색
            </button>
          </div>

          {/* 이미지 업로드 */}
          <label
            className={`block bg-white rounded-3xl ${hasResults ? "p-3 sm:p-8" : "p-8"} text-center border-2 border-dashed cursor-pointer upload-hover ${
              dragActive
                ? "border-[#1E2A3A] bg-[#F6F6F4]"
                : "border-gray-200"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
          >
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div className={`w-14 h-14 bg-[rgba(30,42,58,0.06)] rounded-[16px] ${hasResults ? "hidden sm:flex" : "flex"} items-center justify-center mx-auto mb-4`}>
              <svg
                className="w-6 h-6 text-[#1E2A3A]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <h3 className={hasResults ? "text-sm sm:text-lg font-bold sm:mb-1" : "text-lg font-bold mb-1"}>
              {hasResults ? "다른 사진으로 찾기" : "사진 올리기"}
            </h3>
            <p className={`text-sm text-gray-400 mb-3 ${hasResults ? "hidden sm:block" : ""}`}>
              눌러서 사진을 고르거나 여기로 끌어다 놓으세요
            </p>
            <div className="hidden sm:flex gap-2 justify-center">
              {["JPG", "PNG", "WEBP", "Ctrl+V 붙여넣기"].map((f) => (
                <span
                  key={f}
                  className="text-[11px] font-semibold text-gray-400 bg-gray-100 px-3 py-1 rounded-lg"
                >
                  {f}
                </span>
              ))}
            </div>
          </label>

          {/* 상태 메시지 */}
          {statusMessage && (
            <div className="flex items-center justify-center gap-2 text-[#1E2A3A] text-sm font-semibold">
              <svg
                className="w-5 h-5 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              {statusMessage}
            </div>
          )}
        </div>

        {/* 검색 결과들 — 3열 비교 뷰 */}
        {hasResults && (
          <div className="space-y-10 max-w-[1700px] mx-auto">
            {searchGroups.map((group, groupIdx) => (
              <div key={group.id}>
                {group.loading ? (
                  <div className="bg-white rounded-2xl p-12 text-center text-gray-500">
                    <div className="inline-block w-8 h-8 border-2 border-gray-200 border-t-[#1E2A3A] rounded-full animate-spin mb-3"></div>
                    <div className="text-sm font-semibold">{group.label}</div>
                  </div>
                ) : group.error ? (
                  <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
                    {group.error}
                  </div>
                ) : (
                  <SearchComparisonView
                    preview={group.preview}
                    label={group.label}
                    type={group.type}
                    results={group.results}
                    activeIndex={group.activeIndex}
                    geminiInfo={group.geminiInfo}
                    onSelect={(idx) => setActiveIndex(group.id, idx)}
                    onDismiss={(fabricId) => dismissFabric(group.id, fabricId)}
                    onRemoveGroup={() => removeGroup(group.id)}
                    onPreviewClick={() => openLightbox(group, -1)}
                    onMainImageClick={() => openLightbox(group, group.activeIndex)}
                    onQuickView={() => openQuickViewForActive(group.id)}
                    enableKeyboard={groupIdx === 0}
                    selectedColor={group.userColor ?? null}
                    onColorChange={group.v4 ? (c) => changeGroupColor(group, c) : undefined}
                    colorOptions={COLOR_NAMES}
                    colorBusy={group.colorBusy}
                    refining={group.refining}
                    hasPending={!!group.pending}
                    onApplyPending={() => applyPending(group.id)}
                    onInteract={() => markTouched(group.id)}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {/* 초기 안내 */}
        {!hasResults && (
          <div className="text-center py-10 text-gray-400 text-sm">
            이미지를 업로드하거나 텍스트로 원단을 검색해보세요
          </div>
        )}
      </div>
    </div>
  );
}
