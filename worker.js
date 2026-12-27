// Cloudflare Worker: tiny proxy so your phone never holds the GolfKit key
// and the browser isn't blocked by CORS.
// Setup: Cloudflare dashboard > Workers > Create > paste this file >
// Settings > Variables > add secret GOLFKIT_API_KEY = gk_live_...
// Optional: add variable ALLOWED_ORIGIN = https://your-app.netlify.app
// Then paste the worker's https://....workers.dev address into the app's
// "API address" field and leave the key field empty.

const TOOLS = new Set(["search_courses", "list_holes", "get_hole", "get_green_shape",
  "get_fairway", "get_bunkers", "get_water", "list_tees", "get_tee_scorecard"]);

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const m = new URL(req.url).pathname.match(/^\/v1\/tools\/([a-z_]+)$/);
    if (req.method !== "POST" || !m || !TOOLS.has(m[1]))
      return new Response(JSON.stringify({ error: { code: "not_found", message: "Unknown tool" } }),
        { status: 404, headers: { ...cors, "Content-Type": "application/json" } });
    const up = await fetch("https://api.golfkit.dev/v1/tools/" + m[1], {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.GOLFKIT_API_KEY },
      body: await req.text(),
    });
    return new Response(up.body, {
      status: up.status,
      headers: { ...cors, "Content-Type": "application/json", "Retry-After": up.headers.get("Retry-After") || "" },
    });
  },
};
