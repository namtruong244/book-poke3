/**
 * Cloudflare Worker (Free Tier, < 1 ms CPU) serving the pre-rendered dashboard PNG from R2.
 * URL format for PokeFrame: https://<worker>.workers.dev/dashboard.png?token=<DASH_TOKEN>
 */

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.byteLength !== bb.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < ba.byteLength; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const url = new URL(request.url);
    const expected = env.DASH_TOKEN || "";
    if (expected) {
      const provided = url.searchParams.get("token") || "";
      if (!timingSafeEqual(provided, expected)) {
        return new Response("Forbidden", { status: 403 });
      }
    }

    const key = env.R2_OBJECT_KEY || "dashboard.png";
    const obj = await env.BUCKET.get(key);
    if (!obj) {
      return new Response("Dashboard image not generated yet", { status: 404 });
    }

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("Content-Type", "image/png");
    headers.set("ETag", obj.httpEtag);
    headers.set("Cache-Control", "no-store");

    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    return new Response(obj.body, { status: 200, headers });
  },
};
