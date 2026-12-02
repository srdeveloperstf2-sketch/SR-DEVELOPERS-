import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../supabase/functions/login-with-employee-code/index.ts", import.meta.url),
  "utf8",
);
const corsBlock = source.match(/function cors\(req: Request\) \{([\s\S]*?)\n\}/)?.[1] ?? "";

test("employee login CORS uses the configured origin allowlist", () => {
  assert.match(source, /const origins = \(Deno\.env\.get\("ALLOWED_ORIGINS"\) \?\?/);
  assert.ok(corsBlock, "CORS helper must remain explicit and testable");
  assert.match(corsBlock, /if \(origin && origins\.includes\(origin\)\) headers\["Access-Control-Allow-Origin"\] = origin;/);
});

test("employee login does not reflect arbitrary origins or use a wildcard", () => {
  assert.doesNotMatch(corsBlock, /"Access-Control-Allow-Origin"\s*:\s*origin\s*\|\|\s*"\*"/);
  assert.doesNotMatch(corsBlock, /Access-Control-Allow-Origin.*\*/);
});

test("employee login preflight keeps the required methods and headers without credentials", () => {
  assert.match(corsBlock, /Access-Control-Allow-Methods/);
  assert.match(corsBlock, /Access-Control-Allow-Headers/);
  assert.doesNotMatch(corsBlock, /Access-Control-Allow-Credentials/);
});
