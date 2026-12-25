#!/usr/bin/env node
/**
 * ArchLens — Zero-Dependency Node 22 Full-Stack Server.
 *
 * Serves the static Workbench UI from ./docs and exposes:
 *   GET  /api/health     -> runtime status & configured Nebius/Tavily capability flags
 *   GET  /api/samples    -> built-in visual incident scenarios
 *   GET  /api/models     -> Nebius Token Factory model catalog
 *   POST /api/triage     -> runs 3-stage Nemotron 3.5 Super VL + Tavily triage pipeline
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { listNebiusModels, NEBIUS_MODELS } from "./src/nebius-client.mjs";
import { SAMPLE_INCIDENTS } from "./src/sample-incidents.mjs";
import { exportIncidentMarkdown, runMultimodalTriage } from "./src/triage-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.join(__dirname, "docs");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(payload);
}

function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload exceeds 6 MB limit."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", reject);
  });
}

export function createArchLensServer({
  env = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      });
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "archlens-nebius",
        nebiusConfigured: Boolean(env.NEBIUS_API_KEY),
        tavilyConfigured: Boolean(env.TAVILY_API_KEY),
        defaultVlModel: env.NEBIUS_VL_MODEL || NEBIUS_MODELS.NEMOTRON_VL.id,
        defaultFastModel: env.NEBIUS_FAST_MODEL || NEBIUS_MODELS.NEMOTRON_LIGHTNING.id,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/samples") {
      return sendJson(res, 200, {
        samples: SAMPLE_INCIDENTS.map(({ id, title, category, severity, summary, imageDataUrl, codeContext }) => ({
          id,
          title,
          category,
          severity,
          summary,
          imageDataUrl,
          codeContext,
        })),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/models") {
      try {
        const models = await listNebiusModels({
          apiKey: env.NEBIUS_API_KEY || "",
          fetchImpl,
        });
        return sendJson(res, 200, { ok: true, models });
      } catch (err) {
        return sendJson(res, 502, { ok: false, error: err.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/triage") {
      try {
        const body = await readJsonBody(req);
        const result = await runMultimodalTriage({
          imageDataUrl: body.imageDataUrl || "",
          codeContext: body.codeContext || "",
          userQuestion: body.userQuestion || "Diagnose the root cause and generate a minimal patch.",
          sampleId: body.sampleId || "",
          nebiusApiKey: body.nebiusApiKey || env.NEBIUS_API_KEY || "",
          tavilyApiKey: body.tavilyApiKey || env.TAVILY_API_KEY || "",
          vlModel: body.vlModel || env.NEBIUS_VL_MODEL || NEBIUS_MODELS.NEMOTRON_VL.id,
          fastModel: body.fastModel || env.NEBIUS_FAST_MODEL || NEBIUS_MODELS.NEMOTRON_LIGHTNING.id,
          runLiveTavilyInSandbox: Boolean(body.runLiveTavilyInSandbox),
          fetchImpl,
        });
        return sendJson(res, 200, {
          ok: true,
          report: result,
          markdown: exportIncidentMarkdown(result),
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    // Serve static frontend files from ./docs
    let relPath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    const safePath = path.normalize(path.join(DOCS_DIR, relPath));
    if (!safePath.startsWith(DOCS_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(safePath).pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8787);
  const server = createArchLensServer();
  server.listen(port, "0.0.0.0", () => {
    console.log(`ArchLens server listening on http://localhost:${port}`);
    console.log(`Nebius Token Factory API: ${process.env.NEBIUS_API_KEY ? "LIVE KEY CONFIGURED" : "SANDBOX MODE (set NEBIUS_API_KEY for live inference)"}`);
  });
}
