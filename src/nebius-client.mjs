/**
 * Direct Nebius Token Factory Inference API Client.
 *
 * Calls https://api.tokenfactory.nebius.com/v1/chat/completions directly
 * (no third-party router or proxy), compliant with Nebius AI Builder Hackathon rules.
 *
 * Featured open models:
 * - nvidia/Nemotron-3.5-Super-VL   (120B A12B multimodal vision-language, 1M context)
 * - nvidia/Nemotron-3_5-Lightning  (30B A3B ultra-fast reasoning/query router, 1M context)
 * - Qwen/Qwen3-30B-A3B-Instruct-2507
 */

export const NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";

export const NEBIUS_MODELS = {
  NEMOTRON_VL: {
    id: "nvidia/Nemotron-3.5-Super-VL",
    label: "NVIDIA Nemotron 3.5 Super VL (120B A12B · Vision · 1M ctx)",
    supportsVision: true,
    inputPer1M: 0.30,
    outputPer1M: 0.90,
  },
  NEMOTRON_LIGHTNING: {
    id: "nvidia/Nemotron-3_5-Lightning",
    label: "NVIDIA Nemotron 3.5 Lightning (30B A3B · Fast · 1M ctx)",
    supportsVision: false,
    inputPer1M: 0.06,
    outputPer1M: 0.24,
  },
  NEMOTRON_NANO: {
    id: "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B",
    label: "NVIDIA Nemotron 3 Nano (30B A3B · 262K ctx)",
    supportsVision: false,
    inputPer1M: 0.06,
    outputPer1M: 0.24,
  },
};

/**
 * Estimate inference cost in USD from Nebius Token Factory token usage.
 */
export function estimateNebiusCostUsd(modelId, usage = {}) {
  const entry = Object.values(NEBIUS_MODELS).find((m) => m.id === modelId) || NEBIUS_MODELS.NEMOTRON_VL;
  const promptTokens = Number(usage.prompt_tokens || 0);
  const completionTokens = Number(usage.completion_tokens || 0);
  const usd = (promptTokens / 1_000_000) * entry.inputPer1M + (completionTokens / 1_000_000) * entry.outputPer1M;
  return Number(usd.toFixed(6));
}

/**
 * Build OpenAI-compatible multimodal message content for NVIDIA Nemotron 3.5 Super VL.
 */
export function buildMultimodalUserContent({ text, imageDataUrl }) {
  if (!imageDataUrl) {
    return text;
  }
  return [
    { type: "text", text },
    {
      type: "image_url",
      image_url: { url: imageDataUrl },
    },
  ];
}

/**
 * Direct chat completion call to Nebius Token Factory (/v1/chat/completions).
 */
export async function callNebiusChat({
  apiKey,
  model = NEBIUS_MODELS.NEMOTRON_VL.id,
  messages,
  temperature = 0.2,
  maxTokens = 1400,
  responseFormat = null,
  baseUrl = NEBIUS_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new Error("Missing NEBIUS_API_KEY. Create one at https://tokenfactory.nebius.com.");
  }

  const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const payload = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  };
  if (responseFormat) {
    payload.response_format = responseFormat;
  }

  const startedAt = Date.now();
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${String(apiKey).trim()}`,
    },
    body: JSON.stringify(payload),
  });

  const latencyMs = Date.now() - startedAt;
  const rawText = await res.text();
  let json;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error(`Nebius Token Factory returned non-JSON response (HTTP ${res.status}): ${rawText.slice(0, 200)}`);
  }

  if (!res.ok) {
    const errMsg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    throw new Error(`Nebius Token Factory error (${res.status}): ${errMsg}`);
  }

  const content = json?.choices?.[0]?.message?.content ?? "";
  const usage = json?.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

  return {
    provider: "nebius-token-factory",
    endpoint,
    model: json?.model || model,
    content,
    usage,
    latencyMs,
    estimatedCostUsd: estimateNebiusCostUsd(model, usage),
  };
}

/**
 * Fetch available open models directly from Nebius Token Factory (/v1/models).
 */
export async function listNebiusModels({
  apiKey,
  baseUrl = NEBIUS_BASE_URL,
  fetchImpl = globalThis.fetch,
}) {
  if (!apiKey || !String(apiKey).trim()) {
    return Object.values(NEBIUS_MODELS);
  }
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/models`;
  const res = await fetchImpl(endpoint, {
    headers: { Authorization: `Bearer ${String(apiKey).trim()}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to list Nebius models (HTTP ${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data?.data) ? data.data : Object.values(NEBIUS_MODELS);
}

/**
 * Robustly extract a JSON object from an LLM response (handles markdown code fences).
 */
export function parseJsonFromModelOutput(text) {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}
