// GET /api/stock-fabrics → { base, fabrics } for the "재고 원단 더 둘러보기" section of the weekly landing.
// The landing fetches it only when the section comes near the screen, so the first paint stays light.
import { NextResponse } from "next/server";
import { stockImageBase, type StockFabricsResponse } from "@/lib/stock-fabrics";
import { loadStockFabrics } from "@/lib/stock-fabrics-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const body: StockFabricsResponse = { base: stockImageBase(), fabrics: await loadStockFabrics() };
    return NextResponse.json(body, {
      // the catalogue changes rarely: the CDN keeps it for an hour (serving stale while refreshing); browsers always ask
      headers: { "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400" },
    });
  } catch (error) {
    console.error("[stock-fabrics] lookup failed:", error);
    return NextResponse.json({ error: "재고 원단 목록을 불러오지 못했습니다." }, { status: 500 });
  }
}
