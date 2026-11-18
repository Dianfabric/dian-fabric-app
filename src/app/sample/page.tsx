import type { Metadata } from "next";
import { findFabricsByCodes } from "@/lib/sample-fabrics";
import SampleRequestForm from "./SampleRequestForm";

export const metadata: Metadata = {
  title: "원단 샘플 신청 | DIAN Fabric",
  description: "보고 싶은 원단을 실물 샘플로 받아보세요. 로그인 없이 한 페이지에서 신청할 수 있습니다.",
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";

// /sample?f=LD2101P-05,LD2335P-03&utm_source=instagram&utm_campaign=...
export default async function SamplePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const fabrics = await findFabricsByCodes(sp.f);
  return (
    <SampleRequestForm
      initialFabrics={fabrics}
      utmSource={first(sp.utm_source).slice(0, 100)}
      utmCampaign={first(sp.utm_campaign).slice(0, 100)}
    />
  );
}
