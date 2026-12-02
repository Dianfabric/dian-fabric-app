// "재고 원단 더 둘러보기" on the weekly landing: every stock fabric that has a room preview (the same living room and
// sofa, only the sofa fabric swapped). The list of codes, colour groups and display order lives in
// src/content/stock-fabrics.json (made by marketing-lab/out/stock_upload/prep.py); the images are in Supabase Storage
// under Fabric-images/stock-preview/{rooms,swatches}/<code>.webp. Fabrics that are not active in the catalogue drop out.

export const STOCK_GROUPS = [
  { key: "white", label: "화이트·아이보리", dot: "#F1EEE6" },
  { key: "beige", label: "베이지", dot: "#D6C6AA" },
  { key: "brown", label: "브라운", dot: "#7A5A43" },
  { key: "gray", label: "그레이", dot: "#9A9A96" },
  { key: "black", label: "블랙·차콜", dot: "#2E2D2B" },
  { key: "green", label: "그린", dot: "#4F6B4A" },
  { key: "blue", label: "블루·네이비", dot: "#3D5470" },
  { key: "red", label: "핑크·레드", dot: "#C0605A" },
  { key: "yellow", label: "옐로·오렌지", dot: "#D2A73E" },
] as const;

export type StockGroup = (typeof STOCK_GROUPS)[number]["key"];

/** One entry of src/content/stock-fabrics.json: code, colour group, lightness (only used for ordering). */
export type StockManifestEntry = { c: string; g: StockGroup; l: number };

/** What the browse section needs per fabric (sent to the browser, so kept small). */
export type StockFabric = {
  id: string;
  /** "LD2238B-12" */
  code: string;
  name: string;
  color_code: string;
  group: StockGroup;
  /** "폴리에스터 100%" */
  composition: string;
  /** "폭 140cm" */
  width: string;
  /** Catalogue photo, used on the sample form card. */
  image_url: string | null;
};

export type StockFabricsResponse = {
  /** Base URL of the stock-preview folder: <base>/rooms/<code>.webp and <base>/swatches/<code>.webp */
  base: string;
  fabrics: StockFabric[];
};

export function stockImageBase(): string {
  const override = process.env.STOCK_IMAGE_BASE;
  if (override) return override.replace(/\/$/, "");
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  return `${url}/storage/v1/object/public/Fabric-images/stock-preview`;
}

export const stockRoomUrl = (base: string, code: string) => `${base}/rooms/${encodeURIComponent(code)}.webp`;
export const stockSwatchUrl = (base: string, code: string) => `${base}/swatches/${encodeURIComponent(code)}.webp`;
