import { redirect } from "next/navigation";
import { LOOKS } from "@/content/looks";

// The Instagram profile link points here, so it never has to change: /look always opens the newest week.
export default async function LatestLookPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    for (const v of Array.isArray(value) ? value : value ? [value] : []) query.append(key, v);
  }
  const qs = query.toString();
  redirect(`/look/${LOOKS[0].slug}${qs ? `?${qs}` : ""}`);
}
