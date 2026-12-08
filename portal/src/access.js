// Verifies the Cloudflare Access JWT (Cf-Access-Jwt-Assertion). Fail closed:
// any doubt returns null and the request is refused. Identity and MFA are
// Cloudflare Access's job; this only proves the assertion is genuine, is for
// this application (aud) and has not expired.

const b64urlToBytes = (s) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

const jwksCache = new Map(); // teamDomain -> { at, keys }
const JWKS_TTL_MS = 10 * 60 * 1000;

async function getJwks(teamDomain, fetchFn, nowMs) {
  const hit = jwksCache.get(teamDomain);
  if (hit && nowMs - hit.at < JWKS_TTL_MS) return hit.keys;
  const res = await fetchFn(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error("jwks fetch failed");
  const { keys } = await res.json();
  jwksCache.set(teamDomain, { at: nowMs, keys });
  return keys;
}

export function clearJwksCache() {
  jwksCache.clear();
}

/** @returns {Promise<string|null>} the lower-cased verified email, or null. */
export async function verifyAccessJwt(token, { teamDomain, aud, fetchFn = fetch, nowMs = Date.now() }) {
  try {
    if (!token || !teamDomain || !aud) return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const header = decodeJson(parts[0]);
    if (header.alg !== "RS256" || !header.kid) return null;
    const keys = await getJwks(teamDomain, fetchFn, nowMs);
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64urlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return null;
    const p = decodeJson(parts[1]);
    const nowS = Math.floor(nowMs / 1000);
    const auds = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (!auds.includes(aud)) return null;
    if (p.iss !== `https://${teamDomain}`) return null;
    if (typeof p.exp !== "number" || p.exp <= nowS) return null;
    if (typeof p.nbf === "number" && p.nbf > nowS + 60) return null;
    if (typeof p.email !== "string" || !p.email) return null;
    return p.email.toLowerCase();
  } catch {
    return null;
  }
}
