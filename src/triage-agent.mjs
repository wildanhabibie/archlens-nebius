/**
 * ArchLens 3-Stage Multimodal Incident Triage Agent.
 *
 * Stage 1 (Vision + Long-Context Perception):
 *   Calls NVIDIA Nemotron 3.5 Super VL directly on Nebius Token Factory
 *   to analyze the visual artifact (screenshot/dashboard/architecture diagram) + code/logs.
 * Stage 2 (Live Web Grounding):
 *   Calls Tavily Search API directly to ground candidate causes against live docs/CVEs/issues.
 * Stage 3 (Grounded Patch Synthesis):
 *   Calls Nebius Token Factory to synthesize a verified root-cause report, unified git diff,
 *   causal dependency graph, and verification checklist with cost & latency telemetry.
 */

import {
  buildMultimodalUserContent,
  callNebiusChat,
  NEBIUS_MODELS,
  parseJsonFromModelOutput,
} from "./nebius-client.mjs";
import { searchTavily } from "./tavily-client.mjs";
import { SAMPLE_BY_ID } from "./sample-incidents.mjs";

const STAGE1_SYSTEM_PROMPT = `You are ArchLens Stage 1 — an expert multimodal Staff SRE & Frontend/Cloud Architect powered by NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory.
Inspect the provided visual artifact (screenshot, dashboard, or architecture diagram) together with any code/logs.
Return STRICT JSON only (no prose outside JSON) matching this schema:
{
  "incidentTitle": "short concise incident title",
  "severity": "SEV-1 | SEV-2 | SEV-3",
  "confidence": 0.0-1.0,
  "visualObservations": ["3-4 concrete facts visible in the image"],
  "affectedComponents": ["component names"],
  "primaryHypothesis": "concise technical root-cause hypothesis",
  "tavilyQueries": ["2 targeted web search queries to verify official docs, bug fixes, or CVEs"]
}`;

const STAGE3_SYSTEM_PROMPT = `You are ArchLens Stage 3 — a Principal Engineer synthesizing a grounded incident remediation report on Nebius Token Factory.
Combine Stage 1 visual findings, the provided code/logs, and Stage 2 live Tavily web evidence into STRICT JSON only:
{
  "incidentTitle": "concise title",
  "severity": "SEV-1 | SEV-2 | SEV-3",
  "confidence": 0.0-1.0,
  "rootCause": "clear, evidence-backed root cause explanation",
  "patchDiff": "unified diff patch (--- a/... +++ b/...) or concrete config fix",
  "verificationSteps": ["2-4 concrete verification checks or unit tests"],
  "dependencyGraph": {
    "nodes": [{"id": "n1", "label": "short node label", "kind": "trigger|root|impact|symptom"}],
    "edges": [{"from": "n1", "to": "n2", "label": "short edge label"}]
  }
}`;

/**
 * Run the full 3-stage multimodal triage pipeline.
 * - If `nebiusApiKey` is present, runs live direct Nebius Token Factory + Tavily inference.
 * - If `nebiusApiKey` is omitted and `sampleId` matches a built-in pack, returns the transparent
 *   sandbox trace (optionally enriched with a live Tavily call if `runLiveTavilyInSandbox` is true).
 */
export async function runMultimodalTriage({
  imageDataUrl = "",
  codeContext = "",
  userQuestion = "Diagnose the root cause, verify against live docs, and generate a minimal patch.",
  sampleId = "",
  nebiusApiKey = "",
  tavilyApiKey = "",
  vlModel = NEBIUS_MODELS.NEMOTRON_VL.id,
  fastModel = NEBIUS_MODELS.NEMOTRON_LIGHTNING.id,
  runLiveTavilyInSandbox = false,
  fetchImpl = globalThis.fetch,
} = {}) {
  const hasNebiusKey = Boolean(nebiusApiKey && String(nebiusApiKey).trim());

  if (!hasNebiusKey) {
    const sample = SAMPLE_BY_ID[sampleId];
    if (!sample) {
      throw new Error(
        "NEBIUS_API_KEY is required for live custom image/code triage. Select a built-in scenario for Sandbox Preview or provide your Nebius Token Factory API key.",
      );
    }

    const cloned = structuredClone(sample.sandboxResult);
    if (runLiveTavilyInSandbox && cloned.tavilyQueries?.length) {
      try {
        const liveTavily = await searchTavily({
          query: cloned.tavilyQueries[0],
          apiKey: tavilyApiKey,
          maxResults: 3,
          fetchImpl,
        });
        if (liveTavily.ok && liveTavily.results.length) {
          cloned.tavilySources = liveTavily.results;
          cloned.telemetry.tavilyMode = `live-${liveTavily.mode}`;
        }
      } catch {
        // Keep sandbox sources if offline or rate-limited
      }
    }
    return cloned;
  }

  // Note: Nebius VL endpoints expect raster images (PNG/JPEG/WebP). If SVG data URL is passed,
  // pass it cleanly as structured text description alongside code context so the live call never fails.
  const isRasterDataUrl = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(String(imageDataUrl || ""));
  const visualPromptText = [
    `User request: ${userQuestion}`,
    codeContext ? `\nCode / Config / Logs:\n\`\`\`\n${String(codeContext).slice(0, 12000)}\n\`\`\`` : "",
    !isRasterDataUrl && imageDataUrl ? "\n[Attached visual artifact is a vector architecture/dashboard diagram included in scenario context.]" : "",
  ]
    .filter(Boolean)
    .join("\n");

  // STAGE 1: NVIDIA Nemotron 3.5 Super VL direct inference via Nebius Token Factory
  const stage1Res = await callNebiusChat({
    apiKey: nebiusApiKey,
    model: vlModel,
    messages: [
      { role: "system", content: STAGE1_SYSTEM_PROMPT },
      {
        role: "user",
        content: buildMultimodalUserContent({
          text: visualPromptText,
          imageDataUrl: isRasterDataUrl ? imageDataUrl : "",
        }),
      },
    ],
    temperature: 0.15,
    maxTokens: 1100,
    fetchImpl,
  });

  const stage1 = parseJsonFromModelOutput(stage1Res.content) || {
    incidentTitle: "Multimodal Incident Analysis",
    severity: "SEV-2",
    confidence: 0.78,
    visualObservations: [stage1Res.content.slice(0, 260) || "Analyzed visual and code inputs."],
    affectedComponents: ["Application Runtime"],
    primaryHypothesis: stage1Res.content.slice(0, 400),
    tavilyQueries: [`${userQuestion.slice(0, 80)} root cause fix`],
  };

  // STAGE 2: Live runtime Tavily Search API grounding
  const queries = Array.isArray(stage1.tavilyQueries) && stage1.tavilyQueries.length
    ? stage1.tavilyQueries.slice(0, 2)
    : [`${stage1.incidentTitle} troubleshooting best practices`];

  const tavilySources = [];
  let tavilyMode = "unavailable";
  let tavilyLatencyMs = 0;

  for (const q of queries) {
    try {
      const searchRes = await searchTavily({
        query: q,
        apiKey: tavilyApiKey,
        maxResults: 3,
        fetchImpl,
      });
      tavilyMode = `live-${searchRes.mode}`;
      tavilyLatencyMs += searchRes.latencyMs;
      for (const item of searchRes.results) {
        if (!tavilySources.some((existing) => existing.url === item.url)) {
          tavilySources.push(item);
        }
      }
    } catch {
      // Non-fatal: continue synthesis with Stage 1 visual reasoning if Tavily is unreachable
    }
  }

  // STAGE 3: Grounded Patch Synthesis on Nebius Token Factory
  const synthesisInput = JSON.stringify(
    {
      stage1Findings: stage1,
      codeContext: String(codeContext || "").slice(0, 12000),
      liveTavilyEvidence: tavilySources.slice(0, 5),
    },
    null,
    2,
  );

  const stage3Res = await callNebiusChat({
    apiKey: nebiusApiKey,
    model: fastModel || vlModel,
    messages: [
      { role: "system", content: STAGE3_SYSTEM_PROMPT },
      { role: "user", content: synthesisInput },
    ],
    temperature: 0.15,
    maxTokens: 1400,
    fetchImpl,
  });

  const stage3 = parseJsonFromModelOutput(stage3Res.content) || {
    incidentTitle: stage1.incidentTitle,
    severity: stage1.severity,
    confidence: stage1.confidence,
    rootCause: stage1.primaryHypothesis,
    patchDiff: "# Review Stage 1/Stage 3 output for patch details",
    verificationSteps: ["Run automated unit tests after applying remediation."],
    dependencyGraph: {
      nodes: [
        { id: "n1", label: "Trigger", kind: "trigger" },
        { id: "n2", label: "Root Cause", kind: "root" },
        { id: "n3", label: "User Impact", kind: "symptom" },
      ],
      edges: [
        { from: "n1", to: "n2", label: "causes" },
        { from: "n2", to: "n3", label: "manifests as" },
      ],
    },
  };

  const totalPromptTokens = (stage1Res.usage?.prompt_tokens || 0) + (stage3Res.usage?.prompt_tokens || 0);
  const totalCompletionTokens = (stage1Res.usage?.completion_tokens || 0) + (stage3Res.usage?.completion_tokens || 0);
  const totalCostUsd = Number(((stage1Res.estimatedCostUsd || 0) + (stage3Res.estimatedCostUsd || 0)).toFixed(6));

  return {
    mode: "live-nebius",
    incidentTitle: stage3.incidentTitle || stage1.incidentTitle,
    severity: stage3.severity || stage1.severity || "SEV-2",
    confidence: Number(stage3.confidence ?? stage1.confidence ?? 0.85),
    visualObservations: Array.isArray(stage1.visualObservations) ? stage1.visualObservations : [],
    affectedComponents: Array.isArray(stage1.affectedComponents) ? stage1.affectedComponents : [],
    rootCause: stage3.rootCause || stage1.primaryHypothesis || "",
    tavilyQueries: queries,
    tavilySources,
    patchDiff: stage3.patchDiff || "",
    verificationSteps: Array.isArray(stage3.verificationSteps) ? stage3.verificationSteps : [],
    dependencyGraph: stage3.dependencyGraph || { nodes: [], edges: [] },
    telemetry: {
      provider: "nebius-token-factory",
      endpoint: stage1Res.endpoint,
      vlModel: stage1Res.model,
      fastModel: stage3Res.model,
      tavilyMode,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      latencyMs: stage1Res.latencyMs + stage3Res.latencyMs + tavilyLatencyMs,
      estimatedCostUsd: totalCostUsd,
    },
  };
}

/**
 * Format any ArchLens triage report as a clean Markdown incident postmortem / PR comment.
 */
export function exportIncidentMarkdown(report) {
  const lines = [
    `# ArchLens Incident Report — ${report.incidentTitle}`,
    "",
    `- **Severity:** ${report.severity} · **Confidence:** ${Math.round((report.confidence || 0) * 100)}%`,
    `- **Inference Mode:** \`${report.mode}\` via \`${report.telemetry?.vlModel || "nvidia/Nemotron-3.5-Super-VL"}\` on Nebius Token Factory`,
    `- **Telemetry:** ${report.telemetry?.latencyMs || 0}ms · ${(report.telemetry?.promptTokens || 0) + (report.telemetry?.completionTokens || 0)} tokens · Est. \$${report.telemetry?.estimatedCostUsd ?? 0}`,
    "",
    "## Visual Observations (Nemotron 3.5 Super VL)",
    ...(report.visualObservations || []).map((o) => `- ${o}`),
    "",
    "## Root Cause Analysis",
    report.rootCause || "N/A",
    "",
    "## Live Grounding Evidence (Tavily)",
    ...((report.tavilySources || []).length
      ? report.tavilySources.map((s) => `- [${s.title}](${s.url}) — ${s.snippet}`)
      : ["- No external sources attached."]),
    "",
    "## Recommended Patch",
    "```diff",
    report.patchDiff || "# No diff generated",
    "```",
    "",
    "## Verification Checklist",
    ...(report.verificationSteps || []).map((v) => `- [ ] ${v}`),
    "",
  ];
  return lines.join("\n");
}
