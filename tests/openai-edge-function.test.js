import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('supabase/functions/srd-openai-assistant/index.ts', 'utf8');
const config = fs.readFileSync('supabase/config.toml', 'utf8');

test('AI Edge Function is JWT-protected and disabled by default', () => {
  assert.match(config, /\[functions\.srd-openai-assistant\]\s+verify_jwt = true/);
  assert.match(source, /AI_API_ENABLED.*!== "true"/);
  assert.match(source, /No external request was made/);
});

test('AI Edge Function verifies an active Admin server-side', () => {
  assert.match(source, /auth\.getUser\(\)/);
  assert.match(source, /from\("profiles"\)/);
  assert.match(source, /profile\.is_active !== true/);
  assert.match(source, /toLowerCase\(\) !== "admin"/);
});

test('Provider keys stay server-side and requests are bounded and read-only', () => {
  assert.match(source, /Deno\.env\.get\("GEMINI_API_KEY"\)/);
  assert.match(source, /Deno\.env\.get\("OPENROUTER_API_KEY"\)/);
  assert.match(source, /body\.prompt\.length > 4000/);
  assert.match(source, /No CRM write or tool execution/);
  assert.doesNotMatch(source, /service_role|\.insert\(|\.update\(|\.delete\(/);
});

test('Only explicitly free provider model identifiers are accepted', () => {
  assert.match(source, /model !== "gemini-3\.8-flash"/);
  assert.match(source, /model !== "openrouter\/free" && !model\.endsWith\(":free"\)/);
  assert.match(source, /AI_PROVIDER/);
});

test('Provider calls are server-side, bounded by timeout, and read-only', () => {
  assert.match(source, /generativelanguage\.googleapis\.com/);
  assert.match(source, /openrouter\.ai\/api\/v1\/chat\/completions/);
  assert.match(source, /AbortController/);
});

test('Master AI UI calls only the protected Edge Function', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const master = fs.readFileSync('srd-master-agent.js', 'utf8');
  assert.match(html, /id="srdOpenAiPrompt"/);
  assert.match(html, /id="srdOpenAiRun"/);
  assert.match(master, /functions\.invoke\('srd-openai-assistant'/);
  assert.doesNotMatch(master, /GEMINI_API_KEY|OPENROUTER_API_KEY|generativelanguage\.googleapis\.com/);
});


test('Claude provider is separately disabled by default and uses a server-side key', () => {
  assert.match(source, /provider === "claude"/);
  assert.match(source, /CLAUDE_API_ENABLED.*!== "true"/);
  assert.match(source, /ANTHROPIC_API_KEY/);
  assert.match(source, /api\.anthropic\.com\/v1\/messages/);
  assert.match(source, /claude-haiku-5-5/);
  assert.match(source, /claude-sonnet-5-5/);
  assert.match(source, /Claude API usage is billable/);
  assert.doesNotMatch(source, /ANTHROPIC_API_KEY.*index\.html/);
});

\ntest('OpenAI provider is separately disabled by default and uses a server-side key', () => {
  assert.match(source, /provider === "openai"/);
  assert.match(source, /OPENAI_API_ENABLED.*!== "true"/);
  assert.match(source, /OPENAI_API_KEY/);
  assert.match(source, /api\\.openai\\.com\\/v1\\/responses/);
  assert.match(source, /gpt-4\\.1-mini/);
  assert.match(source, /OpenAI API usage is billable/);
  assert.doesNotMatch(source, /OPENAI_API_KEY.*index\\.html/);
});
