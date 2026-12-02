// Retired legacy endpoint. Outbound CRM email reports were removed by product decision.
// Keep this inert response so a later reviewed manual deployment can disable the live v5 function.
// Do not add database access, email providers, cron secrets, or report delivery here.
const origins = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://srdeveloperstf2-sketch.github.io,https://localhost,capacitor://localhost,http://localhost")
  .split(",").map((value) => value.trim()).filter(Boolean);

function response(req: Request, body: Record<string, unknown>, status: number) {
  const origin = req.headers.get("Origin") ?? "";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Vary": "Origin",
      "Access-Control-Allow-Origin": origins.includes(origin) ? origin : "https://srdeveloperstf2-sketch.github.io",
      "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-cron-secret",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": req.headers.get("Origin") ?? "",
        "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-cron-secret",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Cache-Control": "no-store",
      },
    });
  }
  if (req.method !== "POST") return response(req, { error: "POST required" }, 405);
  return response(req, { error: "CRM email reports are retired." }, 410);
});
