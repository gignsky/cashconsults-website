// Cash Consults client portal Worker, first slice.
// Authorisation is decided here on every request, from the verified Access
// identity alone. A client's storage prefix is derived from that identity,
// never from anything in the request path.
import { verifyAccessJwt } from "./access.js";
import { audit } from "./audit.js";
import { CSS, HTML, JS } from "./page.js";
import { DEFAULT_MAX_BYTES, cleanName, isClientId, keys, typeMatches } from "./rules.js";

const SEC = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...SEC, "content-type": "application/json" } });
const fail = (status) => json({ error: status === 404 ? "not found" : status === 401 ? "unauthorized" : "refused" }, status);

function parse(env, name, fallback) {
  try {
    return JSON.parse(env[name] ?? "");
  } catch {
    return fallback;
  }
}

function whoIs(env, email) {
  const staff = parse(env, "STAFF", []);
  if (Array.isArray(staff) && staff.map((e) => String(e).toLowerCase()).includes(email)) return { role: "staff", email };
  const clients = parse(env, "CLIENTS", {});
  const id = Object.entries(clients).find(([e]) => e.toLowerCase() === email)?.[1];
  if (isClientId(id)) return { role: "client", email, clientId: id };
  return null;
}

const knownClient = (env, id) => isClientId(id) && Object.values(parse(env, "CLIENTS", {})).includes(id);

async function listNames(bucket, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor });
    for (const o of page.objects) out.push({ name: o.key.slice(prefix.length), size: o.size });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function readCapped(request, max) {
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0 || declared > max) return null;
  const buf = await request.arrayBuffer();
  return buf.byteLength > 0 && buf.byteLength <= max ? buf : null;
}

function download(obj, name) {
  return new Response(obj.body, {
    headers: {
      ...SEC,
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}

export async function handle(request, env, deps = {}) {
  const url = new URL(request.url);
  const method = request.method;
  const bucket = env.PORTAL_BUCKET;

  // Static assets of the page itself: nothing confidential, but still behind Access.
  const email = await verifyAccessJwt(request.headers.get("cf-access-jwt-assertion"), {
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    aud: env.ACCESS_AUD,
    ...deps,
  });
  if (!email) return fail(401);
  const me = whoIs(env, email);
  if (!me) return fail(403);

  if (method === "GET" && url.pathname === "/") return new Response(HTML, { headers: { ...SEC, "content-type": "text/html; charset=utf-8" } });
  if (method === "GET" && url.pathname === "/app.js") return new Response(JS, { headers: { ...SEC, "content-type": "text/javascript" } });
  if (method === "GET" && url.pathname === "/app.css") return new Response(CSS, { headers: { ...SEC, "content-type": "text/css" } });

  // CSRF: every state-changing or data request must carry the custom header
  // (forces a CORS preflight, which we never grant) and a same-origin Origin.
  if (request.headers.get("x-portal") !== "1") return fail(403);
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return fail(403);
  }

  const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
  if (parts[0] !== "api") return fail(404);
  const log = (action, clientId, key, bytes) =>
    audit(bucket, { actor: me.email, role: me.role, clientId, action, key, bytes });

  if (me.role === "client") {
    const id = me.clientId;
    if (method === "GET" && parts[1] === "me" && parts.length === 2) return json({ role: "client" });

    if (method === "GET" && parts[1] === "files" && parts.length === 2) {
      const pending = (await listNames(bucket, `quarantine/${id}/`)).map((f) => ({ name: f.name, pending: true }));
      const released = await listNames(bucket, `clients/${id}/uploads/`);
      const deliverables = await listNames(bucket, `clients/${id}/deliverables/`);
      return json({ uploads: [...pending, ...released.map((f) => ({ name: f.name }))], deliverables });
    }

    if (method === "PUT" && parts[1] === "uploads" && parts.length === 3) {
      const name = cleanName(parts[2]);
      if (!name || !typeMatches(name, request.headers.get("content-type"))) return fail(400);
      const max = Number(env.MAX_UPLOAD_BYTES) || DEFAULT_MAX_BYTES;
      const body = await readCapped(request, max);
      if (!body) return fail(400);
      const stored = `${Date.now()}-${name}`;
      const key = keys.quarantine(id, stored);
      await bucket.put(key, body, { httpMetadata: { contentType: "application/octet-stream" } });
      await log("upload", id, key, body.byteLength);
      return json({ stored }, 201);
    }

    if (method === "GET" && parts[1] === "deliverables" && parts.length === 3) {
      const name = cleanName(parts[2]) ?? null;
      const key = name && keys.deliverable(id, name);
      const obj = key && (await bucket.get(key));
      if (!obj) return fail(404);
      await log("download", id, key, obj.size); // fail closed: no audit, no file
      return download(obj, name);
    }
    return fail(404);
  }

  // Staff (the appraiser). Always names a known client explicitly.
  if (method === "GET" && parts[1] === "me" && parts.length === 2) return json({ role: "staff" });
  if (parts[1] === "staff" && parts[2] === "clients" && knownClient(env, parts[3])) {
    const id = parts[3];
    const rest = parts.slice(4);

    if (method === "GET" && rest[0] === "quarantine" && rest.length === 1) {
      return json({ files: await listNames(bucket, `quarantine/${id}/`) });
    }
    // Release is the manual stand-in for the scanner (see README, decision 3).
    if (method === "POST" && rest[0] === "release" && rest.length === 2) {
      const stored = cleanName(rest[1]);
      const src = stored && (await bucket.get(keys.quarantine(id, stored)));
      if (!src) return fail(404);
      const dest = keys.upload(id, stored);
      await bucket.put(dest, await src.arrayBuffer(), { httpMetadata: { contentType: "application/octet-stream" } });
      await bucket.delete(keys.quarantine(id, stored));
      await log("release", id, dest, src.size);
      return json({ released: stored });
    }
    if (method === "GET" && rest[0] === "uploads" && rest.length === 2) {
      const stored = cleanName(rest[1]);
      const obj = stored && (await bucket.get(keys.upload(id, stored)));
      if (!obj) return fail(404);
      await log("view", id, keys.upload(id, stored), obj.size);
      return download(obj, stored);
    }
    if (method === "PUT" && rest[0] === "deliverables" && rest.length === 2) {
      const name = cleanName(rest[1]);
      if (!name || !typeMatches(name, request.headers.get("content-type"))) return fail(400);
      const body = await readCapped(request, Number(env.MAX_UPLOAD_BYTES) || DEFAULT_MAX_BYTES);
      if (!body) return fail(400);
      const key = keys.deliverable(id, name);
      await bucket.put(key, body, { httpMetadata: { contentType: "application/octet-stream" } });
      await log("publish", id, key, body.byteLength);
      return json({ published: name }, 201);
    }
  }
  return fail(404);
}

export default { fetch: (request, env) => handle(request, env) };
