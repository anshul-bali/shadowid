#!/usr/bin/env node
/**
 * Compiles src/worker/index.ts with tsc and rewrites @/ path aliases in dist-worker/
 * to relative paths so Node runs the standalone worker without extra loaders.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "dist-worker");

fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [path.join(root, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.worker.json"],
  { stdio: "inherit" }
);

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (e.name.endsWith(".js")) rewriteFile(full);
  }
}

function resolveRelativeTarget(fromDir, spec) {
  const targetBase = path.join(outDir, spec.slice(2));
  let target = targetBase;
  if (fs.existsSync(targetBase + ".js")) target = targetBase + ".js";
  else if (fs.existsSync(path.join(targetBase, "index.js"))) target = path.join(targetBase, "index.js");
  let rel = path.relative(fromDir, target).replace(/\\/g, "/");
  if (!rel.startsWith(".")) rel = "./" + rel;
  return rel;
}

function rewriteFile(file) {
  const fromDir = path.dirname(file);
  let text = fs.readFileSync(file, "utf8");
  text = text.replace(/(from\s+["'])(\.\.?\/[^"']+)(["'])/g, (_, pre, spec, post) => {
    if (spec.endsWith(".js") || spec.endsWith(".json")) return `${pre}${spec}${post}`;
    const candidate = path.resolve(fromDir, spec);
    if (fs.existsSync(candidate + ".js")) return `${pre}${spec}.js${post}`;
    if (fs.existsSync(path.join(candidate, "index.js"))) return `${pre}${spec}/index.js${post}`;
    return `${pre}${spec}${post}`;
  });
  text = text.replace(/(from\s+["']|import\s*\(\s*["']|require\s*\(\s*["'])(@\/[^"']+)(["'])/g, (_, pre, spec, post) => {
    return `${pre}${resolveRelativeTarget(fromDir, spec)}${post}`;
  });
  fs.writeFileSync(file, text, "utf8");
}

walk(outDir);
console.log("Built standalone worker in dist-worker/worker/index.js");
