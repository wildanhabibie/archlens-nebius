# ArchLens — Multimodal Visual Incident & Architecture Triage Agent

> Built for the **Nebius AI Builder Hackathon (2026–2027)**  
> **Targeting:** Overall Grand Prize (**\$20,000**) · Best Use of NVIDIA (**\$5,000** via `NVIDIA Nemotron 3.5 Super VL`) · Best Use of Tavily (**\$5,000 credits**)

**Live Workbench Demo:** https://wildanhabibie.github.io/archlens-nebius/  
**License:** MIT ([`LICENSE`](./LICENSE))

---

## Why ArchLens?

Production incidents, broken mobile UIs, and cloud architecture flaws are **multimodal by nature** — the truth lives across Grafana latency screenshots, trace waterfalls, UI captures, architecture diagrams, and thousands of lines of code. Text-only chatbots miss visual anomalies and hallucinate outdated library fixes.

**ArchLens** combines **Nebius Token Factory's direct OpenAI-compatible inference API** with **`NVIDIA Nemotron 3.5 Super VL`** (120B A12B vision-language, 1M-token context), **`NVIDIA Nemotron 3.5 Lightning`** (ultra-fast patch synthesis), and **live runtime Tavily Search grounding** in a zero-dependency Node 22 + Web + CLI system.

---

## 3-Stage Multimodal Agent Pipeline

```text
[Visual Artifact (PNG/JPG/SVG)] + [Code / Logs / Diff]
                         │
                         ▼
Stage 1 · Vision & 1M-Context Perception (Direct Nebius Token Factory API)
          POST https://api.tokenfactory.nebius.com/v1/chat/completions
          Model: nvidia/Nemotron-3.5-Super-VL
          -> Extracts visual anomalies, affected components, hypothesis & search queries
                         │
                         ▼
Stage 2 · Live Web Grounding (Direct Tavily Search API)
          POST https://api.tavily.com/search
          -> Verifies official library docs, CVEs & remediation patterns at runtime
                         │
                         ▼
Stage 3 · Grounded Patch & Causal Graph Synthesis (Direct Nebius Token Factory API)
          Model: nvidia/Nemotron-3_5-Lightning (or Nemotron-3.5-Super-VL)
          -> Outputs Unified Git Diff, SVG Causal Root-Cause Graph, Verification Steps & USD Cost Telemetry
```

---

## How We Use Nebius & Partner Technologies

- **Nebius Token Factory (Direct API):** [`src/nebius-client.mjs`](./src/nebius-client.mjs) calls `https://api.tokenfactory.nebius.com/v1/chat/completions` and `/v1/models` directly with `NEBIUS_API_KEY` (zero third-party routers), tracking real latency, token counts, and per-triage USD cost.
- **NVIDIA Nemotron 3.5 Super VL (`nvidia/Nemotron-3.5-Super-VL`):** Powers Stage 1 multimodal perception over uploaded screenshots, observability dashboards, and architecture diagrams paired with long-context source code. Paired with `nvidia/Nemotron-3_5-Lightning` for low-latency Stage 3 patch synthesis.
- **Tavily Search API (`https://api.tavily.com/search`):** [`src/tavily-client.mjs`](./src/tavily-client.mjs) makes live runtime calls (supporting both `TAVILY_API_KEY` and Tavily keyless mode) so every patch is backed by cited, up-to-date documentation instead of hallucinated APIs.

---

## Quick Start (Zero External Dependencies · Node 20/22+)

```bash
# 1. Clone the repository
git clone https://github.com/wildanhabibie/archlens-nebius.git
cd archlens-nebius

# 2. Run the automated unit & HTTP integration test suite
npm test

# 3. Configure Nebius Token Factory & optional Tavily API key
cp .env.example .env
# Add NEBIUS_API_KEY from https://tokenfactory.nebius.com (claim free credits at https://dev.nebius.com/builders)

# 4. Launch the full-stack Web Workbench + /api/triage server
NEBIUS_API_KEY="your-key" npm start
# Open http://localhost:8787
```

### Developer CLI Usage (Terminal & CI/CD)

```bash
# Instant sandbox preview
node cli.mjs --sample pg-pool-502

# Live multimodal triage on any screenshot + source file
NEBIUS_API_KEY="your-key" node cli.mjs --image ./screenshot.png --code ./services/checkout.js
```

---

## Repository Structure

```text
archlens-nebius/
├── LICENSE                     # MIT License (OSI-approved)
├── package.json                # Zero external runtime deps (Node 22 native fetch + node:test)
├── .env.example                # NEBIUS_API_KEY, TAVILY_API_KEY, model config
├── server.mjs                  # Full-stack HTTP server (/api/triage, /api/models, /api/health, ./docs)
├── cli.mjs                     # Terminal & CI/CD multimodal triage runner
├── src/
│   ├── nebius-client.mjs       # Direct Nebius Token Factory API client & cost estimator
│   ├── tavily-client.mjs       # Direct Tavily Search API client (keyed + keyless)
│   ├── triage-agent.mjs        # 3-stage Nemotron 3.5 Super VL + Tavily orchestrator
│   └── sample-incidents.mjs    # 3 built-in visual incident packs (Dashboard, UI Bug, Cloud SPOF)
├── docs/                       # Static GitHub Pages workbench (Sandbox + BYOK Live Mode)
│   ├── index.html
│   ├── styles.css
│   └── app.js
└── tests/
    └── archlens.test.mjs       # Automated unit, contract, and HTTP server tests
```
