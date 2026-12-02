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

  /**
   * Cloudflare Cron Trigger (Free, < 1 ms CPU):
   * Gọi GitHub Actions workflow_dispatch đúng phút :28/:58, không bao giờ bị khóa 60 ngày.
   */
  async scheduled(_controller, env) {
    const token = env.GH_DISPATCH_TOKEN;
    const repo = env.GITHUB_REPO;
    const workflow = env.GITHUB_WORKFLOW || "render-dashboard.yml";
    const ref = env.GITHUB_REF || "main";

    if (!token || !repo) {
      console.warn("Missing GH_DISPATCH_TOKEN or GITHUB_REPO — skipping workflow dispatch");
      return;
    }

    const endpoint = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "pokeframe-dashboard-worker",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref }),
    });

    if (res.status === 204) {
      console.log(`Dispatched ${repo}/${workflow}@${ref}`);
    } else {
      const body = await res.text().catch(() => "");
      console.error(`GitHub dispatch failed: HTTP ${res.status} ${body}`);
    }
  },
};
