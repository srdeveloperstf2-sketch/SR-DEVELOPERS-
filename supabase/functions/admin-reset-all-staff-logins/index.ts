// Bulk staff password reset and employee-code renumbering are intentionally disabled.
// This endpoint previously changed every Manager, Team Leader, and Sales Executive
// (including inactive accounts) and could partially reset credentials before failing.
// Keep the handler inert until a separate, reviewed per-user recovery workflow exists.
const origins = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://srdeveloperstf2-sketch.github.io,https://localhost,capacitor://localhost,http://localhost")
  .split(",").map(v => v.trim()).filter(Boolean);

function reply(req: Request, body: Record<string, unknown>, status = 200) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Vary": "Origin",
      "Access-Control-Allow-Origin": origins.includes(origin) ? origin : "https://srdeveloperstf2-sketch.github.io",
      "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

Deno.serve((req: Request) => {
  const origin = req.headers.get("Origin");
  if (origin && !origins.includes(origin)) return reply(req, { error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin ?? "",
      "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
    }});
  }
  if (req.method !== "POST") return reply(req, { error: "POST required" }, 405);
  return reply(req, {
    error: "Bulk staff reset is permanently disabled. Use the reviewed individual password-reset workflow instead.",
  }, 410);
});
