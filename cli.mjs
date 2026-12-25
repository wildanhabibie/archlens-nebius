#!/usr/bin/env node
/**
 * ArchLens CLI — Run multimodal incident triage directly from terminal or CI.
 *
 * Examples:
 *   node cli.mjs --sample pg-pool-502
 *   NEBIUS_API_KEY=... node cli.mjs --image ./bug.png --code ./services/checkout.js
 */

import fs from "node:fs";
import path from "node:path";
import { exportIncidentMarkdown, runMultimodalTriage } from "./src/triage-agent.mjs";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    }
  }
  return args;
}

function fileToDataUrl(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === ".jpg" || ext === ".jpeg"
    ? "image/jpeg"
    : ext === ".webp"
      ? "image/webp"
      : ext === ".svg"
        ? "image/svg+xml"
        : "image/png";
  const b64 = fs.readFileSync(filePath).toString("base64");
  return `data:${mime};base64,${b64}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage: node cli.mjs [--sample pg-pool-502|mobile-ui-overlap|cloud-spof-diagram] [--image path.png] [--code path.js] [--question '...']");
    return;
  }

  const imageDataUrl = args.image ? fileToDataUrl(args.image) : "";
  const codeContext = args.code ? fs.readFileSync(args.code, "utf8") : "";

  const report = await runMultimodalTriage({
    sampleId: args.sample || (!args.image && !args.code ? "pg-pool-502" : ""),
    imageDataUrl,
    codeContext,
    userQuestion: args.question || "Diagnose the root cause, ground with live docs, and generate a minimal patch.",
    nebiusApiKey: process.env.NEBIUS_API_KEY || "",
    tavilyApiKey: process.env.TAVILY_API_KEY || "",
    runLiveTavilyInSandbox: Boolean(args["live-tavily"]),
  });

  console.log(exportIncidentMarkdown(report));
}

main().catch((err) => {
  console.error("ArchLens CLI error:", err.message);
  process.exit(1);
});
