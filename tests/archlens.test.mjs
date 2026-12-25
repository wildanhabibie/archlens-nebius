import test from "node:test";
import assert from "node:assert/strict";

import {
  buildMultimodalUserContent,
  callNebiusChat,
  estimateNebiusCostUsd,
  NEBIUS_BASE_URL,
  NEBIUS_MODELS,
  parseJsonFromModelOutput,
} from "../src/nebius-client.mjs";
import { searchTavily, TAVILY_SEARCH_URL } from "../src/tavily-client.mjs";
import { exportIncidentMarkdown, runMultimodalTriage } from "../src/triage-agent.mjs";
import { createArchLensServer } from "../server.mjs";

test("callNebiusChat posts directly to Nebius Token Factory with Bearer auth and returns cost telemetry", async () => {
  let capturedUrl = "";
  let capturedInit = null;

  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          model: NEBIUS_MODELS.NEMOTRON_VL.id,
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
        }),
    };
  };

  const res = await callNebiusChat({
    apiKey: "test-nebius-key",
    model: NEBIUS_MODELS.NEMOTRON_VL.id,
    messages: [{ role: "user", content: buildMultimodalUserContent({ text: "Check bug", imageDataUrl: "data:image/png;base64,AAAA" }) }],
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, `${NEBIUS_BASE_URL}/chat/completions`);
  assert.equal(capturedInit.headers.Authorization, "Bearer test-nebius-key");
  const parsedBody = JSON.parse(capturedInit.body);
  assert.equal(parsedBody.model, "nvidia/Nemotron-3.5-Super-VL");
  assert.equal(parsedBody.messages[0].content[1].type, "image_url");
  assert.equal(res.provider, "nebius-token-factory");
  assert.equal(res.estimatedCostUsd, estimateNebiusCostUsd(NEBIUS_MODELS.NEMOTRON_VL.id, { prompt_tokens: 1000, completion_tokens: 500 }));
});

test("searchTavily supports both keyed Bearer mode and zero-config keyless header mode", async () => {
  const seenHeaders = [];
  const mockFetch = async (url, init) => {
    assert.equal(url, TAVILY_SEARCH_URL);
    seenHeaders.push(init.headers);
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          answer: "Use try/finally to release pg clients.",
          results: [{ title: "node-postgres pooling", url: "https://node-postgres.com/features/pooling", content: "Always release client", score: 0.98 }],
        }),
    };
  };

  const keyless = await searchTavily({ query: "pg pool leak", fetchImpl: mockFetch });
  assert.equal(keyless.mode, "keyless");
  assert.equal(seenHeaders[0]["X-Tavily-Access-Mode"], "keyless");
  assert.equal(keyless.results.length, 1);

  const keyed = await searchTavily({ query: "pg pool leak", apiKey: "tvly-secret", fetchImpl: mockFetch });
  assert.equal(keyed.mode, "api_key");
  assert.equal(seenHeaders[1].Authorization, "Bearer tvly-secret");
});

test("parseJsonFromModelOutput extracts fenced and unfenced JSON safely", () => {
  assert.deepEqual(parseJsonFromModelOutput('```json\n{"severity":"SEV-1"}\n```'), { severity: "SEV-1" });
  assert.deepEqual(parseJsonFromModelOutput('Here you go: {"a": 42} thanks'), { a: 42 });
  assert.equal(parseJsonFromModelOutput("not json"), null);
});

test("runMultimodalTriage executes full 3-stage Nebius Nemotron 3.5 Super VL + Tavily pipeline", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.includes("tokenfactory.nebius.com") && calls.filter((c) => c.url.includes("nebius")).length === 1) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            model: "nvidia/Nemotron-3.5-Super-VL",
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    incidentTitle: "Redis SPOF Timeout",
                    severity: "SEV-1",
                    confidence: 0.94,
                    visualObservations: ["Single Redis node receives all traffic"],
                    affectedComponents: ["gateway", "redis"],
                    primaryHypothesis: "Fail-closed single Redis instance",
                    tavilyQueries: ["redis rate limiter circuit breaker fallback"],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 1200, completion_tokens: 240 },
          }),
      };
    }
    if (url.includes("api.tavily.com/search")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            results: [{ title: "Stripe Rate Limiters", url: "https://stripe.com/blog/rate-limiters", content: "Use local fallback", score: 0.97 }],
          }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          model: "nvidia/Nemotron-3_5-Lightning",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  incidentTitle: "Redis SPOF Timeout",
                  severity: "SEV-1",
                  confidence: 0.95,
                  rootCause: "Un-replicated Redis fails closed without timeout.",
                  patchDiff: "--- a/rate.js\n+++ b/rate.js\n+timeout(150)",
                  verificationSteps: ["Stop Redis and verify local fallback."],
                  dependencyGraph: {
                    nodes: [
                      { id: "n1", label: "Traffic", kind: "trigger" },
                      { id: "n2", label: "Redis SPOF", kind: "root" },
                    ],
                    edges: [{ from: "n1", to: "n2", label: "sync call" }],
                  },
                }),
              },
            },
          ],
          usage: { prompt_tokens: 900, completion_tokens: 300 },
        }),
    };
  };

  const report = await runMultimodalTriage({
    imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    codeContext: "await redis.incr(key);",
    nebiusApiKey: "test-nebius-key",
    tavilyApiKey: "test-tavily-key",
    fetchImpl: mockFetch,
  });

  assert.equal(report.mode, "live-nebius");
  assert.equal(calls.length, 3);
  assert.equal(calls[0].body.model, "nvidia/Nemotron-3.5-Super-VL");
  assert.equal(calls[1].url, TAVILY_SEARCH_URL);
  assert.equal(calls[2].body.model, "nvidia/Nemotron-3_5-Lightning");
  assert.equal(report.tavilySources.length, 1);
  assert.equal(report.telemetry.tavilyMode, "live-api_key");
  assert.ok(report.telemetry.estimatedCostUsd > 0);

  const md = exportIncidentMarkdown(report);
  assert.match(md, /# ArchLens Incident Report — Redis SPOF Timeout/);
  assert.match(md, /Stripe Rate Limiters/);
});

test("runMultimodalTriage returns transparent sandbox trace when NEBIUS_API_KEY is absent for sample scenario", async () => {
  const report = await runMultimodalTriage({ sampleId: "pg-pool-502" });
  assert.equal(report.mode, "sandbox");
  assert.equal(report.severity, "SEV-1");
  assert.ok(report.patchDiff.includes("finally"));

  await assert.rejects(() => runMultimodalTriage({ imageDataUrl: "data:image/png;base64,AAAA" }), /NEBIUS_API_KEY is required/i);
});

test("ArchLens HTTP server serves /api/health, /api/samples, /api/triage, and static index.html", async () => {
  const server = createArchLensServer({ env: {} });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.defaultVlModel, "nvidia/Nemotron-3.5-Super-VL");

    const samples = await (await fetch(`${base}/api/samples`)).json();
    assert.equal(samples.samples.length, 3);

    const triage = await (
      await fetch(`${base}/api/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sampleId: "mobile-ui-overlap" }),
      })
    ).json();
    assert.equal(triage.ok, true);
    assert.equal(triage.report.mode, "sandbox");
    assert.match(triage.markdown, /ArchLens Incident Report/);

    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Arch<span class="lime-accent">Lens<\/span>/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
