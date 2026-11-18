"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createCatalogBrowserClient } from "@/lib/supabase-browser";
import { SAMPLE_STATUS_LABELS } from "@/lib/sample-request";

type SampleRequestRow = {
  id: string;
  status: string;
  name: string;
  phone: string;
  email: string | null;
  company_name: string | null;
  business_type: string | null;
  address: string;
  address_detail: string | null;
  fabrics: { id: string; name: string; color_code: string }[];
  extra_fabrics: string | null;
  message: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
  admin_note: string | null;
  created_at: string;
};

type ApiResponse = {
  requests?: SampleRequestRow[];
  stats?: Record<string, number>;
  error?: string;
};

const statusFilterLabels: Record<string, string> = { all: "전체 상태", ...SAMPLE_STATUS_LABELS };

const statusTone: Record<string, string> = {
  new: "bg-amber-50 text-amber-700 border-amber-200",
  shipped: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-gray-100 text-gray-500 border-gray-200",
};

function formatPhone(digits: string) {
  if (digits.startsWith("02")) return digits.replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3");
  return digits.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
}

export default function CatalogAdminSampleRequestsPage() {
  const supabase = createCatalogBrowserClient();
  const [requests, setRequests] = useState<SampleRequestRow[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const params = useMemo(() => {
    const search = new URLSearchParams({ pageSize: "100" });
    if (query.trim()) search.set("q", query.trim());
    if (status !== "all") search.set("status", status);
    return search;
  }, [query, status]);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  }, [supabase.auth]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      const token = await getToken();
      if (!token) {
        if (mounted) {
          setError("관리자 로그인이 필요합니다.");
          setLoading(false);
        }
        return;
      }
      const res = await fetch(`/api/catalog/admin/sample-requests?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json().catch(() => ({}))) as ApiResponse;
      if (!mounted) return;
      if (!res.ok) {
        setError(json.error || "샘플 신청 목록을 불러오지 못했습니다.");
        setRequests([]);
      } else {
        const rows = json.requests || [];
        setRequests(rows);
        setStats(json.stats || {});
        setNotes(Object.fromEntries(rows.map((r) => [r.id, r.admin_note || ""])));
      }
      setLoading(false);
    }
    load();
    return () => {
      mounted = false;
    };
  }, [params, getToken]);

  async function patch(id: string, update: { status?: string; admin_note?: string }) {
    setSavingId(id);
    const token = await getToken();
    if (!token) {
      setError("관리자 로그인이 필요합니다.");
      setSavingId(null);
      return;
    }
    const res = await fetch("/api/catalog/admin/sample-requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, ...update }),
    });
    const json = (await res.json().catch(() => ({}))) as { request?: SampleRequestRow; error?: string };
    setSavingId(null);
    if (!res.ok || !json.request) {
      setError(json.error || "저장하지 못했습니다.");
      return;
    }
    const before = requests.find((r) => r.id === id);
    setRequests((prev) => prev.map((r) => (r.id === id ? json.request! : r)));
    if (update.status && before && before.status !== update.status) {
      setStats((prev) => ({
        ...prev,
        [before.status]: Math.max((prev[before.status] || 0) - 1, 0),
        [update.status!]: (prev[update.status!] || 0) + 1,
      }));
    }
  }

  return (
    <div className="px-4 py-12">
      <div className="mx-auto max-w-[1320px]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold tracking-[.22em] text-[var(--muted)]">CATALOG ADMIN</p>
            <h1 className="mt-2 text-3xl font-extrabold text-[var(--navy)]">샘플 신청</h1>
            <p className="mt-2 text-sm text-[var(--navy2)]">로그인 없이 /sample 페이지에서 들어온 신청입니다.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/admin/customers" className="rounded-2xl border border-[var(--line)] bg-white px-5 py-3 text-sm font-bold text-[var(--navy)]">
              회원 관리
            </Link>
            <Link href="/fabrics" className="rounded-2xl border border-[var(--line)] bg-white px-5 py-3 text-sm font-bold text-[var(--navy)]">
              원단 컬렉션으로
            </Link>
          </div>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          {Object.entries(SAMPLE_STATUS_LABELS).map(([key, label]) => (
            <div key={key} className="rounded-3xl border border-[var(--line)] bg-white p-5 shadow-sm">
              <p className="text-xs font-bold tracking-[.18em] text-[var(--muted)]">{label}</p>
              <strong className="mt-2 block text-3xl text-[var(--navy)]">{stats[key] || 0}</strong>
            </div>
          ))}
        </div>

        <div className="mt-6 grid gap-3 rounded-3xl border border-[var(--line)] bg-white p-4 shadow-sm sm:grid-cols-[1fr_180px]">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="성함, 전화번호, 회사명, 주소, 원단 검색"
            className="rounded-2xl border border-[var(--line)] px-4 py-3 text-sm outline-none focus:border-[var(--navy)]"
          />
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-2xl border border-[var(--line)] px-4 py-3 text-sm">
            {Object.entries(statusFilterLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>

        {error ? (
          <div className="mt-6 rounded-3xl border border-red-100 bg-red-50 p-5 text-sm font-semibold text-red-700">
            {error} <Link href="/login" className="underline">로그인하러 가기</Link>
          </div>
        ) : null}

        <div className="mt-6 overflow-hidden rounded-3xl border border-[var(--line)] bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[var(--soft)] text-xs uppercase tracking-[.12em] text-[var(--muted)]">
                <tr>
                  {["신청일", "원단", "성함 / 연락처", "회사 / 업종", "받는 주소", "요청사항", "유입", "상태", "메모"].map((heading) => (
                    <th key={heading} className="whitespace-nowrap px-4 py-3">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-[var(--navy2)]">불러오는 중…</td></tr>
                ) : null}
                {!loading && requests.length === 0 && !error ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-[var(--navy2)]">샘플 신청이 없습니다.</td></tr>
                ) : null}
                {requests.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-4 text-[var(--navy2)]">
                      {new Date(r.created_at).toLocaleDateString("ko-KR")}
                      <br />
                      <span className="text-xs">{new Date(r.created_at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</span>
                    </td>
                    <td className="min-w-[180px] px-4 py-4">
                      {r.fabrics.map((f) => (
                        <Link key={f.id} href={`/fabric/${f.id}`} target="_blank" className="block font-semibold text-[var(--navy)] underline-offset-2 hover:underline">
                          {f.name} #{f.color_code}
                        </Link>
                      ))}
                      {r.extra_fabrics ? <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--navy2)]">추가: {r.extra_fabrics}</p> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <p className="font-semibold text-[var(--navy)]">{r.name}</p>
                      <a href={`tel:${r.phone}`} className="text-[var(--navy2)] underline-offset-2 hover:underline">{formatPhone(r.phone)}</a>
                      {r.email ? <p className="text-xs text-[var(--navy2)]">{r.email}</p> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      {r.company_name || "-"}
                      {r.business_type ? <p className="text-xs text-[var(--navy2)]">{r.business_type}</p> : null}
                    </td>
                    <td className="min-w-[220px] px-4 py-4">
                      {r.address}
                      {r.address_detail ? <p className="text-xs text-[var(--navy2)]">{r.address_detail}</p> : null}
                    </td>
                    <td className="min-w-[200px] whitespace-pre-wrap px-4 py-4 text-[var(--navy2)]">{r.message || "-"}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-[var(--navy2)]">
                      {r.utm_source || "-"}
                      {r.utm_campaign ? <p>{r.utm_campaign}</p> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <select
                        value={r.status}
                        disabled={savingId === r.id}
                        onChange={(event) => patch(r.id, { status: event.target.value })}
                        className={`rounded-full border px-3 py-1 text-xs font-bold ${statusTone[r.status] || ""}`}
                      >
                        {Object.entries(SAMPLE_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </td>
                    <td className="min-w-[200px] px-4 py-4">
                      <textarea
                        rows={2}
                        value={notes[r.id] ?? ""}
                        onChange={(event) => setNotes((prev) => ({ ...prev, [r.id]: event.target.value }))}
                        onBlur={() => {
                          if ((notes[r.id] ?? "") !== (r.admin_note || "")) patch(r.id, { admin_note: notes[r.id] ?? "" });
                        }}
                        placeholder="발송 송장, 통화 내용 등"
                        className="w-full resize-none rounded-xl border border-[var(--line)] px-3 py-2 text-xs outline-none focus:border-[var(--navy)]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
