import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  hasSeenTimelinesAiMessage,
  verifyTimelinesAiWebhookSecret,
} from "../supabase/functions/_shared/timelinesai-webhook-auth.js";

const webhook = fs.readFileSync("supabase/functions/timelinesai-webhook/index.ts", "utf8");

test("TimelinesAI webhook accepts only a matching x-webhook-secret header", async () => {
  const request = new Request("https://crm.example/webhook", {
    headers: { "x-webhook-secret": "known-test-secret" },
  });
  assert.equal(await verifyTimelinesAiWebhookSecret(request, "known-test-secret"), true);
  assert.equal(await verifyTimelinesAiWebhookSecret(request, "different-secret"), false);
  assert.equal(await verifyTimelinesAiWebhookSecret(request, ""), false);
});

test("query-string secrets are rejected, including when paired with a wrong header", async () => {
  const queryOnly = new Request("https://crm.example/webhook?secret=known-test-secret");
  const wrongHeader = new Request("https://crm.example/webhook?secret=known-test-secret", {
    headers: { "x-webhook-secret": "wrong-secret" },
  });
  assert.equal(await verifyTimelinesAiWebhookSecret(queryOnly, "known-test-secret"), false);
  assert.equal(await verifyTimelinesAiWebhookSecret(wrongHeader, "known-test-secret"), false);
  assert.doesNotMatch(webhook, /searchParams\.get\(["']secret["']\)/);
  assert.match(webhook, /verifyTimelinesAiWebhookSecret\(req, expected\)/);
});

test("message UID detection makes sequential webhook retries idempotent", () => {
  const history = [{ uid: "message-1" }, { uid: "message-2" }];
  assert.equal(hasSeenTimelinesAiMessage(history, "message-1"), true);
  assert.equal(hasSeenTimelinesAiMessage(history, "message-3"), false);
  assert.equal(hasSeenTimelinesAiMessage(null, "message-1"), false);
  assert.equal(hasSeenTimelinesAiMessage(history, ""), false);
  assert.match(webhook, /hasSeenTimelinesAiMessage\(history, messageUid\)/);
});
