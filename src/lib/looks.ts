// Weekly fabric landing pages (/look/<slug>): the spaces from that week's Instagram post, the real fabrics used in
// them, and the sample request form. Content lives in src/content/looks/*.json.

export type LookFabricRef = {
  /** Catalogue code as written on the cards, e.g. "LD2113B-03". */
  code: string;
  /** Short Korean name used on the cards, e.g. "라이트 그레이". */
  label: string;
};

export type LookSpace = {
  tag: string;
  title: string;
  /** Few-letter name for the space switch on the landing, e.g. "한강". Falls back to title. */
  short?: string;
  /** 4:5 photo under public/, e.g. "/looks/2026-w48-living/parisian.jpg". */
  image: string;
  alt: string;
  /** Which fabric is used for which piece, biggest pieces first. */
  uses: { code: string; role: string }[];
};

export type Look = {
  slug: string;
  publishedAt: string;
  eyebrow: string;
  title: string[];
  lead: string;
  ogImage: string;
  fabrics: LookFabricRef[];
  spaces: LookSpace[];
};

/** A fabric of the week joined with its catalogue row (only active fabrics end up here). */
export type LookFabric = LookFabricRef & {
  id: string;
  name: string;
  color_code: string;
  image_url: string | null;
  /** "폴리에스터 70% · 레이온 30%" */
  composition: string;
  /** "폭 140cm" */
  width: string;
  fabric_type: string | null;
};

const FIBRE_KO: Record<string, string> = {
  polyester: "폴리에스터",
  rayon: "레이온",
  viscose: "비스코스",
  cotton: "면",
  linen: "린넨",
  acrylic: "아크릴",
  nylon: "나일론",
  wool: "울",
  spandex: "스판덱스",
  polyurethane: "폴리우레탄",
};

/** "Rayon:30%;Polyester:70%" → "폴리에스터 70% · 레이온 30%" (falls back to the percent columns). */
export function formatComposition(row: {
  composition_note: string | null;
  pl_percent: number | null;
  co_percent: number | null;
  li_percent: number | null;
  other_percent: number | null;
}): string {
  const parts: [string, number][] = [];
  for (const piece of (row.composition_note || "").split(/[;,]/)) {
    const m = piece.trim().match(/^([A-Za-z ]+):\s*(\d+(?:\.\d+)?)%?$/);
    if (m) parts.push([FIBRE_KO[m[1].trim().toLowerCase()] || m[1].trim(), Number(m[2])]);
  }
  if (!parts.length) {
    const cols: [string, number | null][] = [
      ["폴리에스터", row.pl_percent],
      ["면", row.co_percent],
      ["린넨", row.li_percent],
      ["기타", row.other_percent],
    ];
    for (const [name, pct] of cols) if (pct) parts.push([name, pct]);
  }
  return parts
    .sort((a, b) => b[1] - a[1])
    .map(([name, pct]) => `${name} ${Math.round(pct)}%`)
    .join(" · ");
}

export function formatWidth(widthMm: number | null): string {
  return widthMm ? `폭 ${Math.round(widthMm / 10)}cm` : "";
}
