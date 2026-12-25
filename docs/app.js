/**
 * ArchLens Frontend Controller.
 *
 * Works seamlessly in TWO environments:
 *  1. Full-Stack Local/Cloud Server (`npm start`): routes requests through `/api/triage`
 *     which uses `.env` `NEBIUS_API_KEY` + `TAVILY_API_KEY` (or browser-supplied keys).
 *  2. Zero-Backend Static GitHub Pages (`docs/`): supports instant Interactive Sandbox Preview
 *     AND direct browser-to-Nebius Token Factory / Tavily runtime calls when keys are entered.
 */

const NEBIUS_ENDPOINT = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const TAVILY_ENDPOINT = "https://api.tavily.com/search";

function svgToDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const BUILTIN_SAMPLES = [
  {
    id: "pg-pool-502",
    title: "Checkout 502 Spike & PG Pool Leak",
    severity: "SEV-1",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b1220"/><stop offset="100%" stop-color="#111b2e"/></linearGradient></defs>
        <rect width="880" height="500" fill="url(#bg)"/>
        <rect x="20" y="18" width="840" height="44" rx="8" fill="#17243b" stroke="#263a5c"/>
        <text x="38" y="45" fill="#e2e8f0" font-family="monospace" font-size="16" font-weight="700">PROD OBSERVABILITY · checkout-api (us-east-1) · Release v2.18.4</text>
        <rect x="716" y="28" width="128" height="24" rx="12" fill="#7f1d1d" stroke="#ef4444"/>
        <text x="740" y="44" fill="#fecaca" font-family="monospace" font-size="13" font-weight="700">ALERT: 502</text>
        <rect x="20" y="78" width="410" height="210" rx="10" fill="#0f1829" stroke="#233654"/>
        <text x="36" y="102" fill="#94a3b8" font-family="monospace" font-size="13">HTTP 502 &amp; p99 Checkout Latency (ms)</text>
        <line x1="40" y1="255" x2="410" y2="255" stroke="#233654"/>
        <line x1="250" y1="115" x2="250" y2="255" stroke="#f59e0b" stroke-dasharray="5 4"/>
        <text x="256" y="130" fill="#fbbf24" font-family="monospace" font-size="11">deploy v2.18.4 (14:02)</text>
        <polyline points="45,244 100,242 155,245 210,240 250,238 275,180 310,136 355,124 402,120" fill="none" stroke="#ef4444" stroke-width="3.5"/>
        <text x="315" y="114" fill="#fca5a5" font-family="monospace" font-size="13" font-weight="700">p99: 14,820ms</text>
        <rect x="450" y="78" width="410" height="210" rx="10" fill="#0f1829" stroke="#233654"/>
        <text x="466" y="102" fill="#94a3b8" font-family="monospace" font-size="13">PostgreSQL Connection Pool (Max: 100)</text>
        <rect x="470" y="135" width="370" height="32" rx="6" fill="#ef4444"/>
        <text x="482" y="156" fill="#ffffff" font-family="monospace" font-size="13" font-weight="700">ACTIVE: 100 / 100 (100% SATURATED)</text>
        <text x="470" y="198" fill="#fbbf24" font-family="monospace" font-size="13">Waiting clients in queue: 412</text>
        <text x="470" y="222" fill="#94a3b8" font-family="monospace" font-size="12">Error: timeout exceeded when trying to connect</text>
        <text x="470" y="244" fill="#38bdf8" font-family="monospace" font-size="12">Top idle-in-transaction query: SELECT * FROM orders...</text>
        <rect x="20" y="304" width="840" height="176" rx="10" fill="#0f1829" stroke="#233654"/>
        <text x="36" y="328" fill="#94a3b8" font-family="monospace" font-size="13">Distributed Trace Waterfall · POST /api/v2/checkout</text>
        <text x="36" y="358" fill="#e2e8f0" font-family="monospace" font-size="12">1. pool.connect() acquired</text>
        <rect x="280" y="346" width="540" height="16" rx="3" fill="#38bdf8"/>
        <text x="36" y="390" fill="#e2e8f0" font-family="monospace" font-size="12">2. stripe.charges.create() [external HTTP]</text>
        <rect x="310" y="378" width="390" height="16" rx="3" fill="#f59e0b"/>
        <text x="36" y="422" fill="#fca5a5" font-family="monospace" font-size="12">3. throw FraudCheckError() -&gt; EARLY RETURN (no client.release!)</text>
        <rect x="700" y="410" width="120" height="16" rx="3" fill="#ef4444"/>
        <text x="36" y="458" fill="#94a3b8" font-family="monospace" font-size="12">Leaked clients per minute: +18.4 · Gateway timeout: 15,000ms</text>
      </svg>
    `),
    codeContext: `// services/checkout.js (changed in v2.18.4)
export async function processCheckout(pool, paymentClient, req) {
  const client = await pool.connect();
  await client.query("BEGIN");
  const order = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [req.orderId]);

  const charge = await paymentClient.charge(order.rows[0].totalCents, req.token);
  if (charge.riskScore > 85) {
    // Added in v2.18.4: early return skips ROLLBACK and client.release()!
    return { status: 403, error: "High risk transaction blocked" };
  }

  await client.query("UPDATE orders SET status = 'PAID' WHERE id = $1", [req.orderId]);
  await client.query("COMMIT");
  client.release();
  return { status: 200, orderId: req.orderId };
}`,
    sandboxResult: {
      mode: "sandbox",
      incidentTitle: "PostgreSQL Connection Leak on Early Fraud-Check Return Holding Row Locks",
      severity: "SEV-1",
      confidence: 0.97,
      visualObservations: [
        "p99 checkout latency surged from ~42ms to 14,820ms immediately following deploy v2.18.4 at 14:02.",
        "PostgreSQL connection pool hit 100/100 saturation with 412 queued clients and idle-in-transaction locks.",
        "Trace waterfall shows pool.connect() held open across an external payment HTTP call and never released on early return.",
      ],
      affectedComponents: ["checkout-api", "node-postgres pool", "orders table (FOR UPDATE)", "v2.18.4 fraud guard"],
      rootCause:
        "Release v2.18.4 introduced an early return inside processCheckout() when charge.riskScore > 85 without calling ROLLBACK or client.release(). Every blocked checkout leaks a pooled Postgres client in an open 'idle in transaction' state while holding a FOR UPDATE row lock across an external HTTP call, saturating all 100 connections within minutes.",
      tavilySources: [
        {
          title: "node-postgres Documentation — Pooling & Releasing Clients",
          url: "https://node-postgres.com/features/pooling",
          snippet: "Always release checked-out clients inside a try/finally block; leaking clients exhausts the pool and stalls all incoming requests.",
          score: 0.982,
        },
        {
          title: "PostgreSQL Docs — idle_in_transaction_session_timeout",
          url: "https://www.postgresql.org/docs/current/runtime-config-client.html",
          snippet: "Never hold BEGIN / FOR UPDATE locks across slow external HTTP API calls; enforce idle_in_transaction_session_timeout.",
          score: 0.946,
        },
      ],
      patchDiff: `--- a/services/checkout.js
+++ b/services/checkout.js
@@ -1,16 +1,27 @@
 export async function processCheckout(pool, paymentClient, req) {
+  // 1. Read order & run external charge BEFORE opening a DB transaction
+  const { rows } = await pool.query("SELECT id, total_cents FROM orders WHERE id = $1", [req.orderId]);
+  if (!rows.length) return { status: 404, error: "Order not found" };
+
+  const charge = await paymentClient.charge(rows[0].total_cents, req.token);
+  if (charge.riskScore > 85) {
+    return { status: 403, error: "High risk transaction blocked" };
+  }
+
+  // 2. Keep transaction short and ALWAYS release pooled client in finally
   const client = await pool.connect();
-  await client.query("BEGIN");
-  const order = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [req.orderId]);
-  const charge = await paymentClient.charge(order.rows[0].totalCents, req.token);
-  if (charge.riskScore > 85) {
-    return { status: 403, error: "High risk transaction blocked" };
+  try {
+    await client.query("BEGIN");
+    await client.query("UPDATE orders SET status = 'PAID' WHERE id = $1", [req.orderId]);
+    await client.query("COMMIT");
+    return { status: 200, orderId: req.orderId };
+  } catch (err) {
+    await client.query("ROLLBACK").catch(() => {});
+    throw err;
+  } finally {
+    client.release();
   }
-  await client.query("UPDATE orders SET status = 'PAID' WHERE id = $1", [req.orderId]);
-  await client.query("COMMIT");
-  client.release();
-  return { status: 200, orderId: req.orderId };
 }`,
      verificationSteps: [
        "Assert pool.totalCount === pool.idleCount after 50 consecutive riskScore > 85 responses.",
        "Configure PostgreSQL idle_in_transaction_session_timeout = '10s' and pool connectionTimeoutMillis = 3000.",
        "Check pg_stat_activity WHERE state = 'idle in transaction' after canary deploy to verify zero leaks.",
      ],
      dependencyGraph: {
        nodes: [
          { id: "n1", label: "Deploy v2.18.4", kind: "trigger" },
          { id: "n2", label: "Early Return Leak", kind: "root" },
          { id: "n3", label: "PG Pool 100/100", kind: "impact" },
          { id: "n4", label: "HTTP 502 Spike", kind: "symptom" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "skips finally" },
          { from: "n2", to: "n3", label: "+18.4/min" },
          { from: "n3", to: "n4", label: "15s timeout" },
        ],
      },
      telemetry: {
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        tavilyMode: "sandbox",
        promptTokens: 1840,
        completionTokens: 690,
        latencyMs: 1420,
        estimatedCostUsd: 0.001173,
      },
    },
  },
  {
    id: "mobile-ui-overlap",
    title: "Mobile Checkout Banner Overlap",
    severity: "SEV-2",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <rect width="880" height="500" fill="#0b1220"/>
        <rect x="290" y="24" width="300" height="452" rx="28" fill="#0f172a" stroke="#334155" stroke-width="3"/>
        <rect x="306" y="48" width="268" height="404" rx="14" fill="#f8fafc"/>
        <text x="322" y="76" fill="#0f172a" font-family="sans-serif" font-size="16" font-weight="800">Checkout (390px Safari)</text>
        <rect x="322" y="92" width="236" height="72" rx="8" fill="#e2e8f0"/>
        <text x="334" y="122" fill="#334155" font-family="sans-serif" font-size="13">Pro Annual Plan · $120.00</text>
        <text x="334" y="144" fill="#64748b" font-family="sans-serif" font-size="11">Tax included · Instant access</text>
        <rect x="322" y="388" width="236" height="44" rx="10" fill="#2563eb"/>
        <text x="386" y="415" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">Pay $120.00 Now</text>
        <rect x="302" y="368" width="320" height="76" rx="10" fill="rgba(239,68,68,0.92)" stroke="#991b1b" stroke-width="2"/>
        <text x="318" y="396" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="700">Sticky Promo Banner (z-index: 9999)</text>
        <text x="318" y="418" fill="#fee2e2" font-family="sans-serif" font-size="11">width: 420px -&gt; overflows + blocks click!</text>
        <line x1="600" y1="398" x2="665" y2="330" stroke="#ef4444" stroke-width="2" stroke-dasharray="4 3"/>
        <rect x="650" y="275" width="210" height="68" rx="8" fill="#1e293b" stroke="#ef4444"/>
        <text x="664" y="300" fill="#fca5a5" font-family="monospace" font-size="12" font-weight="700">DEFECT DETECTED</text>
        <text x="664" y="320" fill="#e2e8f0" font-family="monospace" font-size="11">CTA obscured + 30px x-overflow</text>
      </svg>
    `),
    codeContext: `/* styles/checkout.css */
.promo-banner {
  position: fixed;
  bottom: 0;
  left: 0;
  width: 420px;
  z-index: 9999;
}
.checkout-footer {
  position: sticky;
  bottom: 0;
  z-index: 10;
}`,
    sandboxResult: {
      mode: "sandbox",
      incidentTitle: "Fixed-Width Promo Banner (z-index: 9999) Intercepts Mobile Checkout CTA",
      severity: "SEV-2",
      confidence: 0.96,
      visualObservations: [
        "Fixed promo banner (420px wide) overflows the 390px mobile viewport horizontally by 30px.",
        "Banner z-index: 9999 sits directly above the sticky 'Pay $120.00 Now' CTA (z-index: 10), blocking taps.",
        "Missing env(safe-area-inset-bottom) padding on mobile Safari checkout footer.",
      ],
      affectedComponents: [".promo-banner", ".checkout-footer", "Mobile Safari 390px"],
      rootCause:
        "The promo banner uses position: fixed with hardcoded width: 420px and z-index: 9999 at bottom: 0, colliding directly with the sticky payment CTA and causing horizontal overflow on 390px viewports.",
      tavilySources: [
        {
          title: "MDN Web Docs — CSS env() safe-area-inset-bottom",
          url: "https://developer.mozilla.org/en-US/docs/Web/CSS/env",
          snippet: "Add padding-bottom: calc(16px + env(safe-area-inset-bottom)) on sticky mobile footers so controls remain reachable.",
          score: 0.964,
        },
        {
          title: "W3C WCAG 2.2 — Focus Not Obscured (Minimum)",
          url: "https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html",
          snippet: "Sticky promo or cookie banners must never cover interactive checkout controls.",
          score: 0.931,
        },
      ],
      patchDiff: `--- a/styles/checkout.css
+++ b/styles/checkout.css
@@ -1,11 +1,14 @@
 .promo-banner {
-  position: fixed;
-  bottom: 0;
-  left: 0;
-  width: 420px;
-  z-index: 9999;
+  position: relative;
+  width: 100%;
+  max-width: 100%;
+  box-sizing: border-box;
+  z-index: 5;
 }
 .checkout-footer {
   position: sticky;
   bottom: 0;
-  z-index: 10;
+  z-index: 40;
+  padding-bottom: calc(14px + env(safe-area-inset-bottom));
+  background: var(--surface, #ffffff);
 }`,
      verificationSteps: [
        "Verify document.documentElement.scrollWidth <= window.innerWidth at 390x844 viewport.",
        "Verify document.elementFromPoint() at the Pay Now CTA center hits the button, not .promo-banner.",
      ],
      dependencyGraph: {
        nodes: [
          { id: "n1", label: "Fixed 420px Banner", kind: "root" },
          { id: "n2", label: "z-index 9999 Stack", kind: "trigger" },
          { id: "n3", label: "CTA Click Blocked", kind: "impact" },
          { id: "n4", label: "Conversion Drop", kind: "symptom" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "bottom: 0" },
          { from: "n2", to: "n3", label: "obscures CTA" },
          { from: "n3", to: "n4", label: "mobile drop" },
        ],
      },
      telemetry: {
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        tavilyMode: "sandbox",
        promptTokens: 1520,
        completionTokens: 540,
        latencyMs: 1180,
        estimatedCostUsd: 0.000942,
      },
    },
  },
  {
    id: "cloud-spof-diagram",
    title: "Multi-Region Gateway Redis SPOF",
    severity: "SEV-2",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <rect width="880" height="500" fill="#0b1220"/>
        <text x="34" y="42" fill="#e2e8f0" font-family="monospace" font-size="16" font-weight="700">AI INFERENCE GATEWAY TOPOLOGY (PROPOSED DESIGN REVIEW)</text>
        <rect x="40" y="95" width="180" height="72" rx="10" fill="#132540" stroke="#38bdf8"/>
        <text x="64" y="128" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="700">US-East Edge</text>
        <text x="64" y="148" fill="#94a3b8" font-family="monospace" font-size="11">12,000 req/s</text>
        <rect x="40" y="305" width="180" height="72" rx="10" fill="#132540" stroke="#38bdf8"/>
        <text x="64" y="338" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="700">EU-North Edge</text>
        <text x="64" y="358" fill="#94a3b8" font-family="monospace" font-size="11">9,400 req/s</text>
        <rect x="330" y="190" width="220" height="96" rx="12" fill="#450a0a" stroke="#ef4444" stroke-width="2.5"/>
        <text x="352" y="224" fill="#fecaca" font-family="monospace" font-size="14" font-weight="700">Single Redis Node</text>
        <text x="352" y="246" fill="#fca5a5" font-family="monospace" font-size="11">Synchronous Auth + Quota</text>
        <text x="352" y="266" fill="#fbbf24" font-family="monospace" font-size="11">NO replica · fail-closed</text>
        <rect x="650" y="185" width="190" height="106" rx="12" fill="#062c22" stroke="#10b981" stroke-width="2"/>
        <text x="668" y="218" fill="#a7f3d0" font-family="monospace" font-size="13" font-weight="700">Nebius Token Factory</text>
        <text x="668" y="242" fill="#6ee7b7" font-family="monospace" font-size="11">Nemotron 3.5 Super VL</text>
        <text x="668" y="264" fill="#94a3b8" font-family="monospace" font-size="11">99.95% GPU SLA</text>
        <line x1="220" y1="131" x2="330" y2="225" stroke="#ef4444" stroke-width="2.5"/>
        <line x1="220" y1="341" x2="330" y2="255" stroke="#ef4444" stroke-width="2.5"/>
        <line x1="550" y1="238" x2="650" y2="238" stroke="#10b981" stroke-width="2.5"/>
      </svg>
    `),
    codeContext: `// gateway/rate-limit.js
export async function checkQuota(redis, apiKey) {
  // Blocks EVERY region if single Redis instance restarts or times out
  const used = await redis.incr(\`quota:\${apiKey}\`);
  if (used > 5000) throw new Error("Rate limit exceeded");
  return true;
}`,
    sandboxResult: {
      mode: "sandbox",
      incidentTitle: "Single-Node Fail-Closed Redis Creates Global Outage Path in Multi-Region Gateway",
      severity: "SEV-2",
      confidence: 0.95,
      visualObservations: [
        "Both US-East (12k req/s) and EU-North (9.4k req/s) edges funnel synchronously into one un-replicated Redis node.",
        "Redis quota check has no timeout and fails closed on network error.",
        "Downstream Nebius Token Factory inference tier is horizontally scalable, leaving Redis as the sole SPOF.",
      ],
      affectedComponents: ["US-East Edge", "EU-North Edge", "Single Redis Node", "gateway/rate-limit.js"],
      rootCause:
        "All global inference traffic depends synchronously on one non-replicated Redis instance with no command timeout or circuit-breaker fallback. Any Redis restart causes a 100% global outage.",
      tavilySources: [
        {
          title: "Stripe Engineering — Scaling API Rate Limiters",
          url: "https://stripe.com/blog/rate-limiters",
          snippet: "Enforce tight Redis command timeouts and fall back to local token buckets so rate-limiter faults never drop healthy traffic.",
          score: 0.971,
        },
        {
          title: "Redis High Availability & Sentinel Documentation",
          url: "https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/",
          snippet: "Deploy regional replicas with failover rather than placing a standalone Redis instance on the global request path.",
          score: 0.942,
        },
      ],
      patchDiff: `--- a/gateway/rate-limit.js
+++ b/gateway/rate-limit.js
@@ -1,6 +1,20 @@
+const localFallback = new Map();
+
 export async function checkQuota(redis, apiKey) {
-  const used = await redis.incr(\`quota:\${apiKey}\`);
-  if (used > 5000) throw new Error("Rate limit exceeded");
-  return true;
+  try {
+    const used = await Promise.race([
+      redis.incr(\`quota:\${apiKey}\`),
+      new Promise((_, reject) => setTimeout(() => reject(new Error("Redis timeout")), 150)),
+    ]);
+    if (used > 5000) throw new Error("Rate limit exceeded");
+    return { allowed: true, source: "redis" };
+  } catch (err) {
+    if (err.message === "Rate limit exceeded") throw err;
+    const bucket = (localFallback.get(apiKey) || 0) + 1;
+    localFallback.set(apiKey, bucket);
+    if (bucket > 500) throw new Error("Local fallback rate limit exceeded");
+    return { allowed: true, source: "local-circuit-breaker" };
+  }
 }`,
      verificationSteps: [
        "Stop Redis in staging and verify p99 gateway latency stays below 180ms via local-circuit-breaker.",
        "Deploy regional Redis replicas in US-East and EU-North with async quota sync.",
      ],
      dependencyGraph: {
        nodes: [
          { id: "n1", label: "US + EU Traffic", kind: "trigger" },
          { id: "n2", label: "Single Redis SPOF", kind: "root" },
          { id: "n3", label: "Fail-Closed Block", kind: "impact" },
          { id: "n4", label: "Global Outage", kind: "symptom" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "21.4k req/s" },
          { from: "n2", to: "n3", label: "no timeout" },
          { from: "n3", to: "n4", label: "100% 500s" },
        ],
      },
      telemetry: {
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        tavilyMode: "sandbox",
        promptTokens: 1610,
        completionTokens: 615,
        latencyMs: 1290,
        estimatedCostUsd: 0.001037,
      },
    },
  },
];

class ArchLensApp {
  constructor() {
    this.activeSampleId = BUILTIN_SAMPLES[0].id;
    this.currentImageDataUrl = BUILTIN_SAMPLES[0].imageDataUrl;
    this.currentReport = BUILTIN_SAMPLES[0].sandboxResult;
    this.hasBackendApi = false;
  }

  async init() {
    this.renderScenarioButtons();
    this.selectSample(this.activeSampleId);
    this.bindEvents();
    await this.probeBackend();
  }

  async probeBackend() {
    try {
      const res = await fetch("./api/health");
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          this.hasBackendApi = true;
          if (data.nebiusConfigured) {
            this.setModePill("LIVE NEBIUS (.env)", true);
          }
        }
      }
    } catch {
      this.hasBackendApi = false;
    }
  }

  setModePill(label, isLive) {
    const pill = document.querySelector("#runtime-mode-pill");
    if (!pill) return;
    pill.textContent = label;
    pill.classList.toggle("mode-live", Boolean(isLive));
    pill.classList.toggle("mode-sandbox", !isLive);
  }

  renderScenarioButtons() {
    const wrap = document.querySelector("#scenario-strip");
    wrap.textContent = "";
    for (const sample of BUILTIN_SAMPLES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `scenario-btn ${sample.id === this.activeSampleId ? "active" : ""}`;
      btn.dataset.sampleId = sample.id;

      const sev = document.createElement("span");
      sev.className = "scenario-sev";
      sev.textContent = sample.severity;

      const title = document.createElement("span");
      title.className = "scenario-title";
      title.textContent = sample.title;

      btn.append(sev, title);
      btn.addEventListener("click", () => this.selectSample(sample.id));
      wrap.append(btn);
    }
  }

  selectSample(id) {
    const sample = BUILTIN_SAMPLES.find((s) => s.id === id) || BUILTIN_SAMPLES[0];
    this.activeSampleId = sample.id;
    this.currentImageDataUrl = sample.imageDataUrl;
    document.querySelector("#artifact-preview").src = sample.imageDataUrl;
    document.querySelector("#code-input").value = sample.codeContext;
    document.querySelectorAll(".scenario-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.sampleId === sample.id);
    });
    this.currentReport = sample.sandboxResult;
    this.renderReport(this.currentReport);
    this.setStatus(`Loaded scenario "${sample.title}". Click Run Multimodal Triage (or enter a NEBIUS_API_KEY for live Nemotron 3.5 Super VL inference).`);
  }

  setStatus(text) {
    const el = document.querySelector("#status-banner");
    if (el) el.textContent = text;
  }

  bindEvents() {
    document.querySelector("#image-file-input")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this.currentImageDataUrl = String(reader.result || "");
        this.activeSampleId = "";
        document.querySelector("#artifact-preview").src = this.currentImageDataUrl;
        document.querySelectorAll(".scenario-btn").forEach((b) => b.classList.remove("active"));
        this.setStatus(`Loaded custom visual artifact "${file.name}". Enter NEBIUS_API_KEY and click Run Multimodal Triage.`);
      };
      reader.readAsDataURL(file);
    });

    document.querySelector("#run-triage-btn")?.addEventListener("click", () => this.runTriage());

    document.querySelector("#copy-patch-btn")?.addEventListener("click", async () => {
      const diff = this.currentReport?.patchDiff || "";
      try {
        await navigator.clipboard.writeText(diff);
        this.setStatus("Copied unified git diff patch to clipboard.");
      } catch {
        this.setStatus("Could not access clipboard automatically — select and copy from the Patch viewer below.");
      }
    });

    document.querySelector("#export-md-btn")?.addEventListener("click", () => {
      const md = this.buildMarkdown(this.currentReport);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `archlens-report-${Date.now()}.md`;
      a.click();
      URL.revokeObjectURL(url);
      this.setStatus("Exported ArchLens Markdown incident postmortem (.md).");
    });
  }

  async runTriage() {
    const btn = document.querySelector("#run-triage-btn");
    const nebiusApiKey = document.querySelector("#nebius-key-input").value.trim();
    const tavilyApiKey = document.querySelector("#tavily-key-input").value.trim();
    const vlModel = document.querySelector("#vl-model-select").value;
    const fastModel = document.querySelector("#fast-model-select").value;
    const codeContext = document.querySelector("#code-input").value;
    const userQuestion = document.querySelector("#question-input").value.trim();

    btn.disabled = true;
    btn.textContent = "Running 3-Stage Triage...";

    try {
      if (this.hasBackendApi) {
        this.setStatus(`Running 3-stage triage via local ArchLens server (${nebiusApiKey ? "live key" : "server config / sandbox"})...`);
        const res = await fetch("./api/triage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: this.currentImageDataUrl,
            codeContext,
            userQuestion,
            sampleId: this.activeSampleId,
            nebiusApiKey,
            tavilyApiKey,
            vlModel,
            fastModel,
            runLiveTavilyInSandbox: true,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        this.currentReport = data.report;
        const isLive = data.report.mode === "live-nebius";
        this.setModePill(isLive ? "LIVE NEBIUS API" : "SANDBOX TRACE", isLive);
        this.renderReport(data.report);
        this.setStatus(
          isLive
            ? `Completed live Nebius Token Factory inference (${data.report.telemetry.vlModel}) in ${data.report.telemetry.latencyMs}ms.`
            : `Completed interactive sandbox walkthrough. Add NEBIUS_API_KEY to execute live NVIDIA Nemotron 3.5 Super VL inference.`,
        );
      } else if (nebiusApiKey) {
        this.setStatus(`Calling Nebius Token Factory (${vlModel}) directly from browser...`);
        const report = await this.runDirectBrowserTriage({
          nebiusApiKey,
          tavilyApiKey,
          vlModel,
          codeContext,
          userQuestion,
        });
        this.currentReport = report;
        this.setModePill("LIVE NEBIUS API", true);
        this.renderReport(report);
        this.setStatus(`Live Nebius Token Factory call succeeded (${report.telemetry.vlModel}, ${report.telemetry.latencyMs}ms).`);
      } else {
        const sample = BUILTIN_SAMPLES.find((s) => s.id === this.activeSampleId);
        if (!sample) {
          throw new Error("Enter your NEBIUS_API_KEY above to run live Nemotron 3.5 Super VL triage on a custom uploaded image.");
        }
        this.currentReport = structuredClone(sample.sandboxResult);
        this.setModePill("SANDBOX TRACE", false);
        this.renderReport(this.currentReport);
        this.setStatus(`Displayed interactive Sandbox Trace for "${sample.title}". Paste NEBIUS_API_KEY or run \`npm start\` locally for live inference.`);
      }
    } catch (err) {
      this.setStatus(`Triage notice: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "Run Multimodal Triage";
    }
  }

  async runDirectBrowserTriage({ nebiusApiKey, tavilyApiKey, vlModel, codeContext, userQuestion }) {
    const isRaster = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(this.currentImageDataUrl);
    const promptText = `You are ArchLens on Nebius Token Factory (${vlModel}). Diagnose this visual incident + code and return STRICT JSON: {"incidentTitle","severity","confidence","visualObservations":[],"affectedComponents":[],"rootCause","tavilyQueries":[],"patchDiff","verificationSteps":[],"dependencyGraph":{"nodes":[{"id","label","kind"}],"edges":[{"from","to","label"}]}}.\nQuestion: ${userQuestion}\nCode:\n${codeContext}`;
    const userContent = isRaster
      ? [
          { type: "text", text: promptText },
          { type: "image_url", image_url: { url: this.currentImageDataUrl } },
        ]
      : promptText;

    const started = Date.now();
    const res = await fetch(NEBIUS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${nebiusApiKey}`,
      },
      body: JSON.stringify({
        model: vlModel,
        messages: [{ role: "user", content: userContent }],
        temperature: 0.15,
        max_tokens: 1400,
      }),
    });
    const latencyMs = Date.now() - started;
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message || `Nebius HTTP ${res.status}`);

    const raw = json?.choices?.[0]?.message?.content || "";
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : raw;
    const s = candidate.indexOf("{");
    const e = candidate.lastIndexOf("}");
    const parsed = s !== -1 && e > s ? JSON.parse(candidate.slice(s, e + 1)) : {
      incidentTitle: "Live Nebius Nemotron Analysis",
      severity: "SEV-2",
      confidence: 0.85,
      visualObservations: [raw.slice(0, 260)],
      affectedComponents: ["Runtime"],
      rootCause: raw.slice(0, 600),
      tavilyQueries: [],
      patchDiff: "# Inspect raw response",
      verificationSteps: ["Run project unit tests."],
      dependencyGraph: { nodes: [], edges: [] },
    };

    let tavilySources = [];
    let tavilyMode = "skipped";
    if (parsed.tavilyQueries?.[0]) {
      try {
        const tHeaders = { "Content-Type": "application/json" };
        if (tavilyApiKey) {
          tHeaders.Authorization = `Bearer ${tavilyApiKey}`;
          tavilyMode = "live-api_key";
        } else {
          tHeaders["X-Tavily-Access-Mode"] = "keyless";
          tavilyMode = "live-keyless";
        }
        const tRes = await fetch(TAVILY_ENDPOINT, {
          method: "POST",
          headers: tHeaders,
          body: JSON.stringify({ query: parsed.tavilyQueries[0], max_results: 3 }),
        });
        if (tRes.ok) {
          const tData = await tRes.json();
          tavilySources = (tData.results || []).map((r) => ({
            title: r.title,
            url: r.url,
            snippet: String(r.content || "").slice(0, 260),
            score: typeof r.score === "number" ? Number(r.score.toFixed(3)) : null,
          }));
        }
      } catch {
        tavilyMode = "cors-or-offline";
      }
    }

    const usage = json.usage || {};
    const cost = ((usage.prompt_tokens || 0) / 1e6) * 0.30 + ((usage.completion_tokens || 0) / 1e6) * 0.90;

    return {
      mode: "live-nebius",
      ...parsed,
      tavilySources,
      telemetry: {
        vlModel: json.model || vlModel,
        tavilyMode,
        promptTokens: usage.prompt_tokens || 0,
        completionTokens: usage.completion_tokens || 0,
        latencyMs,
        estimatedCostUsd: Number(cost.toFixed(6)),
      },
    };
  }

  renderReport(report) {
    const sevEl = document.querySelector("#kpi-severity");
    sevEl.textContent = report.severity || "SEV-2";
    sevEl.className = `kpi-val ${report.severity === "SEV-1" ? "sev-1" : report.severity === "SEV-3" ? "sev-3" : "sev-2"}`;

    document.querySelector("#kpi-model").textContent = (report.telemetry?.vlModel || "Nemotron-3.5-Super-VL").replace("nvidia/", "");
    document.querySelector("#kpi-latency").textContent = `${Number(report.telemetry?.latencyMs || 0).toLocaleString()} ms`;
    document.querySelector("#kpi-cost").textContent = `$${Number(report.telemetry?.estimatedCostUsd || 0).toFixed(4)}`;

    const tags = document.querySelector("#report-tags");
    tags.textContent = "";
    for (const c of report.affectedComponents || []) {
      const span = document.createElement("span");
      span.className = "comp-tag";
      span.textContent = c;
      tags.append(span);
    }

    document.querySelector("#report-title").textContent = report.incidentTitle || "Incident Triage Report";
    document.querySelector("#report-root-cause").textContent = report.rootCause || "";

    const obsList = document.querySelector("#visual-observations");
    obsList.textContent = "";
    for (const obs of report.visualObservations || []) {
      const li = document.createElement("li");
      li.textContent = obs;
      obsList.append(li);
    }

    document.querySelector("#tavily-mode-pill").textContent = `Tavily · ${report.telemetry?.tavilyMode || "sandbox"}`;
    const srcWrap = document.querySelector("#tavily-sources");
    srcWrap.textContent = "";
    for (const s of report.tavilySources || []) {
      const card = document.createElement("div");
      card.className = "source-item";
      const link = document.createElement("a");
      link.href = s.url || "#";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = s.title;
      card.append(link);
      if (s.score !== null && s.score !== undefined) {
        const sc = document.createElement("span");
        sc.className = "source-score";
        sc.textContent = `${Math.round(s.score * 100)}%`;
        card.append(sc);
      }
      const p = document.createElement("p");
      p.className = "source-snippet";
      p.textContent = s.snippet || "";
      card.append(p);
      srcWrap.append(card);
    }

    this.renderDiff(report.patchDiff || "");
    this.renderCausalGraph(report.dependencyGraph);

    const verList = document.querySelector("#verification-list");
    verList.textContent = "";
    for (const step of report.verificationSteps || []) {
      const li = document.createElement("li");
      li.textContent = step;
      verList.append(li);
    }
  }

  renderDiff(diffText) {
    const pre = document.querySelector("#patch-diff");
    pre.textContent = "";
    for (const line of String(diffText || "").split("\n")) {
      const span = document.createElement("span");
      if (line.startsWith("+") && !line.startsWith("+++")) span.className = "diff-add";
      else if (line.startsWith("-") && !line.startsWith("---")) span.className = "diff-del";
      else if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) span.className = "diff-meta";
      else span.className = "diff-ctx";
      span.textContent = line || " ";
      pre.append(span);
    }
  }

  renderCausalGraph(graph) {
    const host = document.querySelector("#causal-graph");
    const nodes = graph?.nodes || [];
    const edges = graph?.edges || [];
    if (!nodes.length) {
      host.textContent = "No causal nodes returned.";
      return;
    }

    const ns = "http://www.w3.org/2000/svg";
    const width = 860;
    const height = 114;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const colors = {
      trigger: { fill: "#172554", stroke: "#38bdf8", text: "#bae6fd" },
      root: { fill: "#450a0a", stroke: "#ef4444", text: "#fecaca" },
      impact: { fill: "#451a03", stroke: "#f59e0b", text: "#fde68a" },
      symptom: { fill: "#1e1b4b", stroke: "#c8ff00", text: "#ecfccb" },
    };

    const boxW = 152;
    const boxH = 54;
    const gap = nodes.length > 1 ? (width - 24 - nodes.length * boxW) / (nodes.length - 1) : 0;
    const pos = new Map();

    nodes.forEach((n, idx) => {
      const x = 12 + idx * (boxW + gap);
      const y = 38;
      pos.set(n.id, { x, y, cx: x + boxW / 2, cy: y + boxH / 2 });
    });

    // Draw edges
    for (const edge of edges) {
      const a = pos.get(edge.from);
      const b = pos.get(edge.to);
      if (!a || !b) continue;
      const x1 = a.x + boxW;
      const x2 = b.x - 4;
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(x1));
      line.setAttribute("y1", String(a.cy));
      line.setAttribute("x2", String(x2));
      line.setAttribute("y2", String(b.cy));
      line.setAttribute("stroke", "#64748b");
      line.setAttribute("stroke-width", "2");
      svg.append(line);

      const arrow = document.createElementNS(ns, "polygon");
      arrow.setAttribute("points", `${x2 + 4},${b.cy} ${x2 - 4},${b.cy - 4.5} ${x2 - 4},${b.cy + 4.5}`);
      arrow.setAttribute("fill", "#64748b");
      svg.append(arrow);

      if (edge.label) {
        const lbl = document.createElementNS(ns, "text");
        lbl.setAttribute("x", String((x1 + b.x) / 2));
        lbl.setAttribute("y", String(a.y - 11));
        lbl.setAttribute("text-anchor", "middle");
        lbl.setAttribute("fill", "#94a3b8");
        lbl.setAttribute("font-size", "11");
        lbl.setAttribute("font-family", "monospace");
        lbl.textContent = edge.label;
        svg.append(lbl);
      }
    }

    // Draw nodes
    for (const n of nodes) {
      const p = pos.get(n.id);
      const c = colors[n.kind] || colors.trigger;
      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("x", String(p.x));
      rect.setAttribute("y", String(p.y));
      rect.setAttribute("width", String(boxW));
      rect.setAttribute("height", String(boxH));
      rect.setAttribute("rx", "10");
      rect.setAttribute("fill", c.fill);
      rect.setAttribute("stroke", c.stroke);
      rect.setAttribute("stroke-width", "1.8");
      svg.append(rect);

      const kindTxt = document.createElementNS(ns, "text");
      kindTxt.setAttribute("x", String(p.cx));
      kindTxt.setAttribute("y", String(p.y + 18));
      kindTxt.setAttribute("text-anchor", "middle");
      kindTxt.setAttribute("fill", c.stroke);
      kindTxt.setAttribute("font-size", "9");
      kindTxt.setAttribute("font-weight", "800");
      kindTxt.textContent = String(n.kind || "STEP").toUpperCase();
      svg.append(kindTxt);

      const labelTxt = document.createElementNS(ns, "text");
      labelTxt.setAttribute("x", String(p.cx));
      labelTxt.setAttribute("y", String(p.y + 38));
      labelTxt.setAttribute("text-anchor", "middle");
      labelTxt.setAttribute("fill", c.text);
      labelTxt.setAttribute("font-size", "11.5");
      labelTxt.setAttribute("font-weight", "700");
      labelTxt.textContent = String(n.label || "").slice(0, 20);
      svg.append(labelTxt);
    }

    host.textContent = "";
    host.append(svg);
  }

  buildMarkdown(report) {
    return [
      `# ArchLens Incident Report — ${report.incidentTitle}`,
      "",
      `- **Severity:** ${report.severity}`,
      `- **Model:** ${report.telemetry?.vlModel || "nvidia/Nemotron-3.5-Super-VL"} (Nebius Token Factory)`,
      `- **Grounding:** Tavily (${report.telemetry?.tavilyMode || "sandbox"})`,
      "",
      "## Root Cause",
      report.rootCause || "",
      "",
      "## Unified Patch Diff",
      "```diff",
      report.patchDiff || "",
      "```",
      "",
      "## Verification Steps",
      ...(report.verificationSteps || []).map((v) => `- [ ] ${v}`),
    ].join("\n");
  }
}

new ArchLensApp().init();
