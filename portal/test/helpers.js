// Test fixtures. Everything here is fake: example.test addresses, client-001/002.
import { clearJwksCache } from "../src/access.js";

export class FakeBucket {
  constructor() { this.m = new Map(); }
  async put(key, body) {
    const data = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
    this.m.set(key, data);
  }
  async get(key) {
    const d = this.m.get(key);
    if (!d) return null;
    return { body: new Response(d).body, size: d.byteLength, arrayBuffer: async () => d.slice().buffer };
  }
  async delete(key) { this.m.delete(key); }
  async list({ prefix = "" } = {}) {
    const objects = [...this.m].filter(([k]) => k.startsWith(prefix)).map(([key, d]) => ({ key, size: d.byteLength }));
    return { objects, truncated: false };
  }
  keys(prefix = "") { return [...this.m.keys()].filter((k) => k.startsWith(prefix)); }
}

const b64u = (buf) => Buffer.from(buf).toString("base64url");
export const TEAM = "team.example.test";
export const AUD = "aud-test-001";

export async function makeIdp() {
  clearJwksCache();
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const fetchFn = async () => new Response(JSON.stringify({ keys: [jwk] }));
  async function token(email, over = {}, signKey = pair.privateKey) {
    const header = b64u(JSON.stringify({ alg: "RS256", kid: "k1" }));
    const now = Math.floor(Date.now() / 1000);
    const payload = b64u(JSON.stringify({ email, aud: [AUD], iss: `https://${TEAM}`, exp: now + 600, ...over }));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signKey, new TextEncoder().encode(`${header}.${payload}`));
    return `${header}.${payload}.${b64u(sig)}`;
  }
  return { fetchFn, token, pair };
}

export const ENV = (bucket) => ({
  PORTAL_BUCKET: bucket,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
  CLIENTS: JSON.stringify({ "a@client.example.test": "client-001", "b@client.example.test": "client-002" }),
  STAFF: JSON.stringify(["staff@firm.example.test"]),
});

export function req(path, { method = "GET", token, type, body, headers = {} } = {}) {
  const h = { "x-portal": "1", ...headers };
  if (token) h["cf-access-jwt-assertion"] = token;
  if (type) h["content-type"] = type;
  if (body !== undefined) h["content-length"] = String(body.length);
  return new Request(`https://portal.example.test${path}`, { method, headers: h, body });
}
