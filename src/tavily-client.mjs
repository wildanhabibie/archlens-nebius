/**
 * Direct Tavily Live Web Search API Client.
 *
 * Calls https://api.tavily.com/search at runtime to ground visual incident diagnoses
 * against live library changelogs, CVEs, GitHub issues, and official documentation.
 * Supports both authenticated TAVILY_API_KEY and Tavily keyless access mode.
 */

export const TAVILY_SEARCH_URL = "https://api.tavily.com/search";

/**
 * Execute a real runtime Tavily Search API call.
 */
export async function searchTavily({
  query,
  apiKey = "",
  maxResults = 4,
  searchDepth = "basic",
  includeAnswer = true,
  fetchImpl = globalThis.fetch,
}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    return { ok: false, mode: "skipped", query: "", answer: "", results: [], latencyMs: 0 };
  }

  const headers = {
    "Content-Type": "application/json",
  };
  let mode = "keyless";
  if (apiKey && String(apiKey).trim()) {
    headers.Authorization = `Bearer ${String(apiKey).trim()}`;
    mode = "api_key";
  } else {
    headers["X-Tavily-Access-Mode"] = "keyless";
  }

  const startedAt = Date.now();
  const res = await fetchImpl(TAVILY_SEARCH_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query: cleanQuery,
      max_results: Math.min(8, Math.max(1, Number(maxResults) || 4)),
      search_depth: searchDepth,
      include_answer: includeAnswer,
    }),
  });
  const latencyMs = Date.now() - startedAt;

  const rawText = await res.text();
  let json;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error(`Tavily returned non-JSON response (HTTP ${res.status}): ${rawText.slice(0, 180)}`);
  }

  if (!res.ok) {
    const errMsg = json?.detail?.error || json?.error || json?.message || `HTTP ${res.status}`;
    throw new Error(`Tavily Search error (${res.status}): ${errMsg}`);
  }

  const results = (Array.isArray(json.results) ? json.results : []).map((r) => ({
    title: String(r.title || "Untitled Source"),
    url: String(r.url || ""),
    snippet: String(r.content || "").slice(0, 320),
    score: typeof r.score === "number" ? Number(r.score.toFixed(3)) : null,
  }));

  return {
    ok: true,
    provider: "tavily-search-api",
    endpoint: TAVILY_SEARCH_URL,
    mode,
    query: cleanQuery,
    answer: String(json.answer || ""),
    results,
    latencyMs,
  };
}
