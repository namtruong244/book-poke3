/**
 * Cloudflare Worker serving:
 * - Pre-rendered dashboard PNG from R2 at /dashboard.png?token=<DASH_TOKEN>
 * - Protected admin API at /api/* for the /admin web editor
 * - Cron trigger calling GitHub Actions workflow_dispatch
 */

import { DEFAULT_CONFIG, mergeConfig } from "../../renderer/src/config.mjs";

const MAX_CONFIG_BYTES = 64 * 1024;

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.byteLength !== bb.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < ba.byteLength; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function checkAdminAuth(request, env) {
  const secret = env.ADMIN_TOKEN || env.DASH_TOKEN || "";
  if (!secret) {
    return jsonResponse({ error: "ADMIN_TOKEN chưa được cấu hình" }, 503);
  }
  const authHeader = request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = match ? match[1] : "";
  if (!timingSafeEqual(provided, secret)) {
    return jsonResponse({ error: "Sai mật khẩu hoặc chưa đăng nhập" }, 401);
  }
  return null;
}

async function dispatchRender(env) {
  if (env.LAMBDA_RENDER_URL) {
    const res = await fetch(env.LAMBDA_RENDER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.LAMBDA_RENDER_TOKEN || ""}`,
        "User-Agent": "pokeframe-dashboard-worker",
      },
    });
    const rawText = await res.text().catch(() => "");
    let body = null;
    try {
      body = rawText ? JSON.parse(rawText) : null;
    } catch {
      body = null;
    }
    if (res.ok && body?.ok !== false) {
      return {
        ok: true,
        completed: true,
        backend: "aws-lambda",
        status: res.status,
        message: "Rendered via AWS Lambda",
        result: body,
      };
    }
    return {
      ok: false,
      completed: false,
      backend: "aws-lambda",
      status: res.status,
      message: `AWS Lambda render failed: HTTP ${res.status} ${body?.error || rawText}`.trim(),
    };
  }

  const token = env.GH_DISPATCH_TOKEN;
  const repo = env.GITHUB_REPO;
  const workflow = env.GITHUB_WORKFLOW || "render-dashboard.yml";
  const ref = env.GITHUB_REF || "main";

  if (!token || !repo) {
    return {
      ok: false,
      completed: false,
      status: 0,
      message: "Thiếu LAMBDA_RENDER_URL hoặc GH_DISPATCH_TOKEN/GITHUB_REPO — không thể kích hoạt render",
    };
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
    return {
      ok: true,
      completed: false,
      backend: "github-actions",
      status: 204,
      message: `Dispatched ${repo}/${workflow}@${ref}`,
    };
  }
  const body = await res.text().catch(() => "");
  return {
    ok: false,
    completed: false,
    backend: "github-actions",
    status: res.status,
    message: `GitHub dispatch failed: HTTP ${res.status} ${body}`.trim(),
  };
}

async function handleApi(request, env, url) {
  const authError = checkAdminAuth(request, env);
  if (authError) return authError;

  const path = url.pathname;
  const imageKey = env.R2_OBJECT_KEY || "dashboard.png";
  const configKey = env.R2_CONFIG_KEY || "config.json";

  if (path === "/api/config" && request.method === "GET") {
    const obj = await env.BUCKET.get(configKey);
    let stored = {};
    if (obj) {
      try {
        stored = JSON.parse(await obj.text());
      } catch {
        stored = {};
      }
    }
    return jsonResponse({
      config: mergeConfig(stored),
      defaults: DEFAULT_CONFIG,
      saved: Boolean(obj),
    });
  }

  if (path === "/api/config" && request.method === "PUT") {
    const clHeader = request.headers.get("Content-Length");
    if (clHeader && Number(clHeader) > MAX_CONFIG_BYTES) {
      return jsonResponse({ error: "Payload vượt quá 64 KB" }, 413);
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_CONFIG_BYTES) {
      return jsonResponse({ error: "Payload vượt quá 64 KB" }, 413);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonResponse({ error: "JSON không hợp lệ" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Cấu hình phải là JSON object" }, 400);
    }

    const cfg = mergeConfig(body);
    await env.BUCKET.put(configKey, JSON.stringify(cfg, null, 2), {
      httpMetadata: { contentType: "application/json" },
    });
    return jsonResponse({ ok: true, config: cfg });
  }

  if (path === "/api/render" && request.method === "POST") {
    const result = await dispatchRender(env);
    return jsonResponse(result, result.ok ? 200 : 502);
  }

  if (path === "/api/status" && request.method === "GET") {
    const [imgHead, cfgHead] = await Promise.all([
      env.BUCKET.head(imageKey),
      env.BUCKET.head(configKey),
    ]);
    return jsonResponse({
      image: imgHead ? { uploaded: imgHead.uploaded.toISOString(), size: imgHead.size } : null,
      config: cfgHead ? { uploaded: cfgHead.uploaded.toISOString(), size: cfgHead.size } : null,
      dispatchConfigured: Boolean(env.LAMBDA_RENDER_URL || (env.GH_DISPATCH_TOKEN && env.GITHUB_REPO)),
      renderBackend: env.LAMBDA_RENDER_URL ? "aws-lambda" : "github-actions",
    });
  }

  if (path === "/api/dashboard.png" && request.method === "GET") {
    const obj = await env.BUCKET.get(imageKey);
    if (!obj) {
      return new Response("Dashboard image not generated yet", { status: 404 });
    }
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("Content-Type", "image/png");
    headers.set("ETag", obj.httpEtag);
    headers.set("Cache-Control", "no-store");
    return new Response(obj.body, { status: 200, headers });
  }

  return jsonResponse({ error: "Not Found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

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
    if (!env.LAMBDA_RENDER_URL && (!env.GH_DISPATCH_TOKEN || !env.GITHUB_REPO)) {
      console.warn("Missing LAMBDA_RENDER_URL and GH_DISPATCH_TOKEN/GITHUB_REPO — skipping render");
      return;
    }
    const res = await dispatchRender(env);
    if (res.ok) {
      console.log(res.message);
    } else {
      console.error(res.message);
    }
  },
};
