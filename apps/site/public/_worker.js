const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_PLANS = new Set(["personal", "pro", "undecided"]);
const ALLOWED_CYCLES = new Set(["annual", "monthly"]);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function sanitizeField(value, maxLength = 80) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

async function persistToKv(kv, record) {
  const key = `ea:${record.createdAt}:${record.id}`;
  await kv.put(key, JSON.stringify(record));
  await kv.put(`email:${record.email.toLowerCase()}`, JSON.stringify(record));
}

async function persistToD1(db, record) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS early_access_signups (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        plan TEXT NOT NULL,
        billing_cycle TEXT NOT NULL,
        primary_need TEXT NOT NULL,
        region TEXT NOT NULL,
        storage_estimate TEXT NOT NULL,
        locale TEXT NOT NULL,
        country TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
    )
    .run();

  await db
    .prepare(
      `INSERT INTO early_access_signups
        (id, email, plan, billing_cycle, primary_need, region, storage_estimate, locale, country, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      record.id,
      record.email,
      record.plan,
      record.billingCycle,
      record.primaryNeed,
      record.region,
      record.storageEstimate,
      record.locale,
      record.country,
      record.createdAt,
    )
    .run();
}

async function notifyWebhook(webhookUrl, record) {
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      event: "edgeever_cloud_early_access",
      ...record,
      text: `[EdgeEver Cloud Early Access] ${record.email} | plan=${record.plan} (${record.billingCycle}) | need=${record.primaryNeed} | region=${record.region} | storage=${record.storageEstimate} | country=${record.country}`,
    }),
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/early-access") {
      if (env && env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonResponse({ ok: false, error: "not_found" }, 404);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          allow: "POST, OPTIONS",
          "cache-control": "no-store",
        },
      });
    }

    if (request.method !== "POST") {
      return jsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "invalid_json" }, 400);
    }

    // Silently accept honeypot bot submissions without persisting.
    if (sanitizeField(body?.website, 120)) {
      return jsonResponse({ ok: true, id: "accepted" }, 200);
    }

    const email = sanitizeField(body?.email, 254).toLowerCase();
    if (!email || !EMAIL_PATTERN.test(email)) {
      return jsonResponse({ ok: false, error: "invalid_email" }, 400);
    }

    const rawPlan = sanitizeField(body?.plan, 32).toLowerCase();
    const rawCycle = sanitizeField(body?.billingCycle, 32).toLowerCase();

    const record = {
      id: crypto.randomUUID(),
      email,
      plan: ALLOWED_PLANS.has(rawPlan) ? rawPlan : "personal",
      billingCycle: ALLOWED_CYCLES.has(rawCycle) ? rawCycle : "annual",
      primaryNeed: sanitizeField(body?.primaryNeed, 80),
      region: sanitizeField(body?.region, 80),
      storageEstimate: sanitizeField(body?.storageEstimate, 80),
      locale: sanitizeField(body?.locale, 16) || "en-US",
      country: typeof request.cf?.country === "string" ? request.cf.country : "unknown",
      createdAt: new Date().toISOString(),
    };

    const tasks = [];

    if (env?.EARLY_ACCESS_KV && typeof env.EARLY_ACCESS_KV.put === "function") {
      tasks.push(persistToKv(env.EARLY_ACCESS_KV, record));
    }

    if (env?.EARLY_ACCESS_DB && typeof env.EARLY_ACCESS_DB.prepare === "function") {
      tasks.push(persistToD1(env.EARLY_ACCESS_DB, record));
    }

    try {
      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    } catch (err) {
      console.error("[edgeever-early-access] storage error:", err);
      return jsonResponse({ ok: false, error: "storage_error" }, 500);
    }

    if (typeof env?.EARLY_ACCESS_WEBHOOK_URL === "string" && env.EARLY_ACCESS_WEBHOOK_URL.startsWith("https://")) {
      const webhookPromise = notifyWebhook(env.EARLY_ACCESS_WEBHOOK_URL, record).catch((err) => {
        console.error("[edgeever-early-access] webhook error:", err);
      });
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(webhookPromise);
      } else {
        await webhookPromise;
      }
    }

    console.log("[edgeever-early-access]", JSON.stringify(record));
    return jsonResponse({ ok: true, id: record.id }, 200);
  },
};
