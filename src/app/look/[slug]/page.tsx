import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LOOKS } from "@/content/looks";
import { findLookFabrics } from "@/lib/look-fabrics";
import type { LookFabric } from "@/lib/looks";
import LookLanding from "./LookLanding";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";
const findLook = (slug: string) => LOOKS.find((look) => look.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const look = findLook((await params).slug);
  if (!look) return {};
  const title = `${look.title.join(" ")} | DIAN Fabric`;
  return {
    title,
    description: look.lead,
    openGraph: { title, description: look.lead, images: [{ url: look.ogImage, width: 1200, height: 630 }] },
  };
}

// /look/2026-w48-living?utm_source=instagram&utm_campaign=...
export default async function LookPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const look = findLook(slug);
  if (!look) notFound();

  let fabrics: LookFabric[] = [];
  try {
    fabrics = await findLookFabrics(look.fabrics);
  } catch (error) {
    // The photos still render; the form falls back to typing fabric codes.
    console.error("[look] fabric lookup failed:", error);
  }

  return (
    <LookLanding
      look={look}
      fabrics={fabrics}
      utmSource={first(sp.utm_source).slice(0, 100)}
      utmCampaign={(first(sp.utm_campaign) || look.slug).slice(0, 100)}
    />
  );
}
