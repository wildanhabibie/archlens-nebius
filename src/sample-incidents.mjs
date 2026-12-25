/**
 * Built-in Visual Incident Scenarios for ArchLens (Nebius AI Builder Hackathon).
 * Each scenario includes:
 *  - Original custom-authored SVG visual artifact (renderable as data URL or PNG)
 *  - Accompanying code / config / log context (1M-context multimodal showcase)
 *  - Structured sandbox trace matching the exact live Nemotron 3.5 Super VL + Tavily schema
 */

function svgToDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export const SAMPLE_INCIDENTS = [
  {
    id: "pg-pool-502",
    title: "Production Checkout 502 Spike & Postgres Pool Exhaustion",
    category: "Observability Dashboard · Backend Incident",
    severity: "SEV-1",
    summary: "Grafana latency panel shows p99 spiking from 42ms to 14.8s right after release v2.18.4, while pgBouncer active clients hit 100/100.",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0b1220"/>
            <stop offset="100%" stop-color="#111b2e"/>
          </linearGradient>
        </defs>
        <rect width="880" height="500" fill="url(#bg)"/>
        <rect x="20" y="18" width="840" height="44" rx="8" fill="#17243b" stroke="#263a5c"/>
        <text x="38" y="45" fill="#e2e8f0" font-family="monospace" font-size="16" font-weight="700">PROD OBSERVABILITY · checkout-api (us-east-1) · Release v2.18.4</text>
        <rect x="716" y="28" width="128" height="24" rx="12" fill="#7f1d1d" stroke="#ef4444"/>
        <text x="740" y="44" fill="#fecaca" font-family="monospace" font-size="13" font-weight="700">ALERT: 502</text>

        <!-- Panel 1: p99 latency -->
        <rect x="20" y="78" width="410" height="210" rx="10" fill="#0f1829" stroke="#233654"/>
        <text x="36" y="102" fill="#94a3b8" font-family="monospace" font-size="13">HTTP 502 &amp; p99 Checkout Latency (ms)</text>
        <line x1="40" y1="255" x2="410" y2="255" stroke="#233654"/>
        <line x1="250" y1="115" x2="250" y2="255" stroke="#f59e0b" stroke-dasharray="5 4"/>
        <text x="256" y="130" fill="#fbbf24" font-family="monospace" font-size="11">deploy v2.18.4 (14:02)</text>
        <polyline points="45,244 100,242 155,245 210,240 250,238 275,180 310,136 355,124 402,120" fill="none" stroke="#ef4444" stroke-width="3.5"/>
        <text x="315" y="114" fill="#fca5a5" font-family="monospace" font-size="13" font-weight="700">p99: 14,820ms</text>

        <!-- Panel 2: DB pool -->
        <rect x="450" y="78" width="410" height="210" rx="10" fill="#0f1829" stroke="#233654"/>
        <text x="466" y="102" fill="#94a3b8" font-family="monospace" font-size="13">PostgreSQL Connection Pool (Max: 100)</text>
        <rect x="470" y="135" width="370" height="32" rx="6" fill="#1e293b"/>
        <rect x="470" y="135" width="370" height="32" rx="6" fill="#ef4444"/>
        <text x="482" y="156" fill="#ffffff" font-family="monospace" font-size="13" font-weight="700">ACTIVE: 100 / 100 (100% SATURATED)</text>
        <text x="470" y="198" fill="#fbbf24" font-family="monospace" font-size="13">Waiting clients in queue: 412</text>
        <text x="470" y="222" fill="#94a3b8" font-family="monospace" font-size="12">Error: timeout exceeded when trying to connect</text>
        <text x="470" y="244" fill="#38bdf8" font-family="monospace" font-size="12">Top idle-in-transaction query: SELECT * FROM orders...</text>

        <!-- Panel 3: Trace waterfall -->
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
        "PostgreSQL connection pool reached 100/100 saturation with 412 waiting clients and idle-in-transaction queries.",
        "Distributed trace shows pool.connect() held open across an external payment HTTP call and never released on FraudCheckError early return.",
      ],
      affectedComponents: ["checkout-api", "node-postgres pool", "orders table (FOR UPDATE row lock)", "v2.18.4 fraud guard"],
      rootCause:
        "Release v2.18.4 introduced an early return inside processCheckout() when charge.riskScore > 85 without calling ROLLBACK or client.release(). Every blocked checkout leaks a pooled Postgres client in an open 'idle in transaction' state while also holding a FOR UPDATE lock across an external network call, exhausting all 100 pool connections within minutes and causing cascading HTTP 502 gateway timeouts.",
      tavilyQueries: [
        "node-postgres pg pool.connect client.release leak idle in transaction try finally",
        "postgresql avoid holding transaction open during external HTTP API call",
      ],
      tavilySources: [
        {
          title: "node-postgres Documentation — Pooling & Releasing Clients",
          url: "https://node-postgres.com/features/pooling",
          snippet: "You must always release a checked-out client inside a try/finally block; leaking clients causes the pool to exhaust and hang all subsequent requests.",
          score: 0.982,
        },
        {
          title: "PostgreSQL Best Practices — Avoiding Idle-in-Transaction Locks",
          url: "https://www.postgresql.org/docs/current/runtime-config-client.html",
          snippet: "Set idle_in_transaction_session_timeout and never invoke slow external HTTP APIs while holding FOR UPDATE row locks inside a BEGIN block.",
          score: 0.946,
        },
      ],
      patchDiff: `--- a/services/checkout.js
+++ b/services/checkout.js
@@ -1,16 +1,27 @@
 export async function processCheckout(pool, paymentClient, req) {
+  // 1. Read order amount & execute external charge BEFORE holding DB transaction locks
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
-
-  const charge = await paymentClient.charge(order.rows[0].totalCents, req.token);
-  if (charge.riskScore > 85) {
-    // Added in v2.18.4: early return skips ROLLBACK and client.release()!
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
-
-  await client.query("UPDATE orders SET status = 'PAID' WHERE id = $1", [req.orderId]);
-  await client.query("COMMIT");
-  client.release();
-  return { status: 200, orderId: req.orderId };
 }`,
      verificationSteps: [
        "Add unit test asserting pool.totalCount === pool.idleCount after 50 consecutive riskScore > 85 responses.",
        "Configure PostgreSQL idle_in_transaction_session_timeout = '10s' and pool connectionTimeoutMillis = 3000.",
        "Monitor pg_stat_activity WHERE state = 'idle in transaction' after canary deploy to verify 0 leaked connections.",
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
          { from: "n2", to: "n3", label: "+18.4/min leak" },
          { from: "n3", to: "n4", label: "15s timeout" },
        ],
      },
      telemetry: {
        provider: "nebius-token-factory",
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        fastModel: "nvidia/Nemotron-3_5-Lightning",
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
    title: "Mobile Checkout Sticky Banner Blocking Primary Pay Button",
    category: "Visual UI Defect · Frontend Regression",
    severity: "SEV-2",
    summary: "iOS Safari checkout screenshot shows the cookie/promo drawer overlapping the Pay Now CTA and overflowing horizontally on 390px viewport.",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <rect width="880" height="500" fill="#0b1220"/>
        <!-- Phone frame -->
        <rect x="290" y="24" width="300" height="452" rx="28" fill="#0f172a" stroke="#334155" stroke-width="3"/>
        <rect x="306" y="48" width="268" height="404" rx="14" fill="#f8fafc"/>
        <text x="322" y="76" fill="#0f172a" font-family="sans-serif" font-size="16" font-weight="800">Checkout (390px Safari)</text>
        <rect x="322" y="92" width="236" height="72" rx="8" fill="#e2e8f0"/>
        <text x="334" y="122" fill="#334155" font-family="sans-serif" font-size="13">Pro Annual Plan · $120.00</text>
        <text x="334" y="144" fill="#64748b" font-family="sans-serif" font-size="11">Tax included · Instant access</text>

        <!-- Primary pay button partially hidden -->
        <rect x="322" y="388" width="236" height="44" rx="10" fill="#2563eb"/>
        <text x="386" y="415" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">Pay $120.00 Now</text>

        <!-- Overlapping sticky promo banner (z-index: 9999) -->
        <rect x="302" y="368" width="320" height="76" rx="10" fill="rgba(239,68,68,0.92)" stroke="#991b1b" stroke-width="2"/>
        <text x="318" y="396" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="700">Sticky Promo Banner (z-index: 9999)</text>
        <text x="318" y="418" fill="#fee2e2" font-family="sans-serif" font-size="11">width: 420px -&gt; overflows + blocks click!</text>

        <!-- Callout annotations -->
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
        "Red fixed promo banner (420px wide) overflows the 390px mobile viewport horizontally by 30px.",
        "Banner z-index: 9999 sits directly above the sticky blue 'Pay $120.00 Now' button (z-index: 10), blocking pointer taps.",
        "Missing env(safe-area-inset-bottom) padding on mobile Safari checkout footer.",
      ],
      affectedComponents: [".promo-banner", ".checkout-footer", "Mobile Safari 390px viewport"],
      rootCause:
        "The promo banner uses position: fixed with a hardcoded width: 420px and z-index: 9999 at bottom: 0, colliding directly with the sticky checkout payment bar and preventing users on 390px devices from clicking Pay Now.",
      tavilyQueries: [
        "CSS env safe-area-inset-bottom sticky footer mobile safari",
        "WCAG 2.2 Focus Not Obscured sticky banner overlapping button",
      ],
      tavilySources: [
        {
          title: "MDN Web Docs — env() safe-area-inset-bottom for Mobile Browsers",
          url: "https://developer.mozilla.org/en-US/docs/Web/CSS/env",
          snippet: "Use padding-bottom: calc(16px + env(safe-area-inset-bottom)) on fixed/sticky footers so iOS Safari home indicators never obscure controls.",
          score: 0.964,
        },
        {
          title: "W3C WCAG 2.2 — Success Criterion 2.4.11 Focus Not Obscured",
          url: "https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html",
          snippet: "Sticky headers, cookie banners, and promotional drawers must never cover interactive checkout buttons or focused controls.",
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
        "Run Playwright elementFromPoint() check on the Pay Now button center to guarantee zero overlay interception.",
      ],
      dependencyGraph: {
        nodes: [
          { id: "n1", label: "Fixed 420px Banner", kind: "root" },
          { id: "n2", label: "z-index 9999 Stack", kind: "trigger" },
          { id: "n3", label: "CTA Click Blocked", kind: "impact" },
          { id: "n4", label: "Mobile Conversion Drop", kind: "symptom" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "bottom: 0 collision" },
          { from: "n2", to: "n3", label: "covers z-index 10" },
          { from: "n3", to: "n4", label: "checkout failure" },
        ],
      },
      telemetry: {
        provider: "nebius-token-factory",
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        fastModel: "nvidia/Nemotron-3_5-Lightning",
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
    title: "Multi-Region AI Gateway Architecture Single Point of Failure",
    category: "System Architecture Review · Cloud Resilience",
    severity: "SEV-2",
    summary: "Architecture diagram routes EU + US traffic through a single un-replicated Redis rate-limiter without circuit-breaker fallback.",
    imageDataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 500">
        <rect width="880" height="500" fill="#0b1220"/>
        <text x="34" y="42" fill="#e2e8f0" font-family="monospace" font-size="16" font-weight="700">AI INFERENCE GATEWAY TOPOLOGY (PROPOSED DESIGN REVIEW)</text>

        <!-- Regions -->
        <rect x="40" y="95" width="180" height="72" rx="10" fill="#132540" stroke="#38bdf8"/>
        <text x="64" y="128" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="700">US-East Edge</text>
        <text x="64" y="148" fill="#94a3b8" font-family="monospace" font-size="11">12,000 req/s</text>

        <rect x="40" y="305" width="180" height="72" rx="10" fill="#132540" stroke="#38bdf8"/>
        <text x="64" y="338" fill="#e2e8f0" font-family="monospace" font-size="13" font-weight="700">EU-North Edge</text>
        <text x="64" y="358" fill="#94a3b8" font-family="monospace" font-size="11">9,400 req/s</text>

        <!-- Single Redis SPOF -->
        <rect x="330" y="190" width="220" height="96" rx="12" fill="#450a0a" stroke="#ef4444" stroke-width="2.5"/>
        <text x="352" y="224" fill="#fecaca" font-family="monospace" font-size="14" font-weight="700">Single Redis Node</text>
        <text x="352" y="246" fill="#fca5a5" font-family="monospace" font-size="11">Synchronous Auth + Quota</text>
        <text x="352" y="266" fill="#fbbf24" font-family="monospace" font-size="11">NO replica · fail-closed</text>

        <!-- Nebius GPU Pool -->
        <rect x="650" y="185" width="190" height="106" rx="12" fill="#062c22" stroke="#10b981" stroke-width="2"/>
        <text x="668" y="218" fill="#a7f3d0" font-family="monospace" font-size="13" font-weight="700">Nebius Token Factory</text>
        <text x="668" y="242" fill="#6ee7b7" font-family="monospace" font-size="11">Nemotron 3.5 Super VL</text>
        <text x="668" y="264" fill="#94a3b8" font-family="monospace" font-size="11">99.95% GPU SLA</text>

        <!-- Arrows -->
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
        "Both US-East (12k req/s) and EU-North (9.4k req/s) edge gateways funnel synchronously into one un-replicated Redis node.",
        "Redis node is configured fail-closed with no timeout or local token-bucket fallback.",
        "Downstream Nebius Token Factory inference tier is horizontally scalable, making the central Redis node the sole availability bottleneck.",
      ],
      affectedComponents: ["US-East Edge", "EU-North Edge", "Single Redis Node", "gateway/rate-limit.js"],
      rootCause:
        "All global inference traffic depends synchronously on one non-replicated Redis instance with no timeout or degraded-mode fallback. A single Redis failover or cross-region network blip takes down 100% of API requests.",
      tavilyQueries: [
        "distributed rate limiter fail open circuit breaker redis timeout best practices",
        "Redis Sentinel Cluster high availability multi-region rate limiting",
      ],
      tavilySources: [
        {
          title: "Stripe Engineering — Scaling API Rate Limiters with Graceful Degradation",
          url: "https://stripe.com/blog/rate-limiters",
          snippet: "Production rate limiters should enforce tight Redis command timeouts and degrade to local in-memory token buckets rather than failing closed.",
          score: 0.971,
        },
        {
          title: "Redis High Availability Documentation",
          url: "https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/",
          snippet: "Never run a single standalone Redis node on the critical path of multi-region traffic; deploy regional replicas with circuit breakers.",
          score: 0.942,
        },
      ],
      patchDiff: `--- a/gateway/rate-limit.js
+++ b/gateway/rate-limit.js
@@ -1,6 +1,20 @@
+const localFallback = new Map();
+
 export async function checkQuota(redis, apiKey) {
-  // Blocks EVERY region if single Redis instance restarts or times out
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
+    // Degrade gracefully to local token bucket so Redis outage never drops healthy GPU traffic
+    const bucket = (localFallback.get(apiKey) || 0) + 1;
+    localFallback.set(apiKey, bucket);
+    if (bucket > 500) throw new Error("Local fallback rate limit exceeded");
+    return { allowed: true, source: "local-circuit-breaker" };
+  }
 }`,
      verificationSteps: [
        "Chaos-test by stopping Redis and confirming p99 gateway latency stays below 180ms via local-circuit-breaker.",
        "Deploy regional Redis replicas in US-East and EU-North with async quota reconciliation.",
      ],
      dependencyGraph: {
        nodes: [
          { id: "n1", label: "US + EU Traffic", kind: "trigger" },
          { id: "n2", label: "Single Redis SPOF", kind: "root" },
          { id: "n3", label: "Fail-Closed Block", kind: "impact" },
          { id: "n4", label: "Global API Outage", kind: "symptom" },
        ],
        edges: [
          { from: "n1", to: "n2", label: "21.4k req/s" },
          { from: "n2", to: "n3", label: "no timeout" },
          { from: "n3", to: "n4", label: "100% 500s" },
        ],
      },
      telemetry: {
        provider: "nebius-token-factory",
        vlModel: "nvidia/Nemotron-3.5-Super-VL",
        fastModel: "nvidia/Nemotron-3_5-Lightning",
        tavilyMode: "sandbox",
        promptTokens: 1610,
        completionTokens: 615,
        latencyMs: 1290,
        estimatedCostUsd: 0.001037,
      },
    },
  },
];

export const SAMPLE_BY_ID = Object.fromEntries(SAMPLE_INCIDENTS.map((s) => [s.id, s]));
