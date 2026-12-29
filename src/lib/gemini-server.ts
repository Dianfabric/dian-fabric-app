/**
 * One Gemini call for the photo search routes: timeout, API key in a header (never in a URL that could be logged),
 * and one searchable log line per failure — `[ai-unavailable] route=… reason=… status=…`.
 *
 * reason: "billing" (credits / payment), "auth" (key), "quota" (rate limit), "timeout", "network", "upstream".
 */
export type GeminiFailure = "billing" | "auth" | "quota" | "timeout" | "network" | "upstream";
export type GeminiResult =
  | { ok: true; text: string; finishReason?: string }
  | { ok: false; reason: GeminiFailure; status: number | null };

function classify(status: number, body: string): GeminiFailure {
  if (status === 402 || /credits? (are|is) depleted|billing/i.test(body)) return "billing";
  if (status === 401 || status === 403 || /api key/i.test(body)) return "auth";
  if (status === 429) return "quota";
  return "upstream";
}

export async function callGemini(route: string, model: string, body: unknown, timeoutMs: number): Promise<GeminiResult> {
  const t0 = Date.now();
  const fail = (reason: GeminiFailure, status: number | null, detail: string): GeminiResult => {
    console.error(`[ai-unavailable] route=${route} reason=${reason} status=${status ?? "-"} model=${model} ms=${Date.now() - t0} ${detail.replace(/\s+/g, " ").slice(0, 300)}`);
    return { ok: false, reason, status };
  };
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return fail("auth", null, "GEMINI_API_KEY is not set");
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return fail(classify(res.status, detail), res.status, detail);
    }
    const data = await res.json();
    const cand = data?.candidates?.[0];
    const text = ((cand?.content?.parts || []) as { text?: string }[]).map((p) => p.text || "").join("").trim();
    if (!text) return fail("upstream", res.status, `empty answer, finishReason=${cand?.finishReason}`);
    return { ok: true, text, finishReason: cand?.finishReason };
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return fail(timedOut ? "timeout" : "network", null, e instanceof Error ? e.message : String(e));
  }
}

/** Response body for a failed AI step. `code` lets the client skip further AI calls when they cannot succeed. */
export const aiUnavailable = (r: { reason: GeminiFailure }) => ({
  error: "AI 분석을 지금 사용할 수 없습니다",
  code: "AI_UNAVAILABLE",
  reason: r.reason,
});
