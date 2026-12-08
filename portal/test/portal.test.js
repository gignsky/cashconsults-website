import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { handle } from "../src/index.js";
import { ENV, FakeBucket, makeIdp, req } from "./helpers.js";

let bucket, env, idp, call;
const PDF = "application/pdf";
beforeEach(async () => {
  bucket = new FakeBucket();
  env = ENV(bucket);
  idp = await makeIdp();
  call = (r) => handle(r, env, { fetchFn: idp.fetchFn });
});
const as = (email, over) => idp.token(email, over);
const A = "a@client.example.test", B = "b@client.example.test", S = "staff@firm.example.test";

describe("authentication", () => {
  it("refuses no token, a bad signature, wrong audience and expiry", async () => {
    assert.equal((await call(req("/api/files"))).status, 401);
    const other = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign"]);
    assert.equal((await call(req("/api/files", { token: await idp.token(A, {}, other.privateKey) }))).status, 401);
    assert.equal((await call(req("/api/files", { token: await as(A, { aud: ["wrong"] }) }))).status, 401);
    assert.equal((await call(req("/api/files", { token: await as(A, { exp: 1 }) }))).status, 401);
  });
  it("refuses a verified identity that is neither client nor staff", async () => {
    assert.equal((await call(req("/api/files", { token: await as("x@nobody.example.test") }))).status, 403);
  });
  it("refuses data requests without the custom header", async () => {
    const r = req("/api/files", { token: await as(A), headers: { "x-portal": "0" } });
    assert.equal((await call(r)).status, 403);
  });
  it("refuses a cross-origin state change", async () => {
    const r = req("/api/uploads/a.pdf", { method: "PUT", token: await as(A), type: PDF, body: "x", headers: { origin: "https://evil.example.test" } });
    assert.equal((await call(r)).status, 403);
  });
});

describe("upload", () => {
  it("lands in quarantine under the caller's own id, and is audited", async () => {
    const r = await call(req("/api/uploads/doc.pdf", { method: "PUT", token: await as(A), type: PDF, body: "%PDF-fake" }));
    assert.equal(r.status, 201);
    assert.equal(bucket.keys("quarantine/client-001/").length, 1);
    assert.equal(bucket.keys("clients/").length, 0);
    const ev = JSON.parse(new TextDecoder().decode(bucket.m.get(bucket.keys("audit/")[0])));
    assert.equal(ev.action, "upload");
    assert.equal(ev.clientId, "client-001");
    assert.ok(!JSON.stringify(ev).includes("%PDF"));
  });
  it("rejects bad names, traversal, wrong type, disallowed extension, oversize, empty", async () => {
    const t = await as(A);
    for (const n of ["..%2Fx.pdf", "a%2Fb.pdf", ".hidden.pdf", "run.exe", "noext", "a..b.pdf"]) {
      assert.equal((await call(req(`/api/uploads/${n}`, { method: "PUT", token: t, type: PDF, body: "x" }))).status, 400, n);
    }
    assert.equal((await call(req("/api/uploads/a.pdf", { method: "PUT", token: t, type: "text/html", body: "x" }))).status, 400);
    env.MAX_UPLOAD_BYTES = "4";
    assert.equal((await call(req("/api/uploads/a.pdf", { method: "PUT", token: t, type: PDF, body: "12345" }))).status, 400);
    env.MAX_UPLOAD_BYTES = "";
    assert.equal((await call(req("/api/uploads/a.pdf", { method: "PUT", token: t, type: PDF, body: "" }))).status, 400);
    assert.equal(bucket.keys("quarantine/").length, 0);
  });
  it("fails closed when the audit write fails: nothing is downloadable", async () => {
    await bucket.put("clients/client-001/deliverables/r.pdf", "x");
    const real = bucket.put.bind(bucket);
    bucket.put = async (k, ...a) => { if (k.startsWith("audit/")) throw new Error("down"); return real(k, ...a); };
    await assert.rejects(call(req("/api/deliverables/r.pdf", { token: await as(A) })));
  });
});

describe("isolation: client A never reaches client B", () => {
  beforeEach(async () => {
    await bucket.put("clients/client-002/deliverables/b-report.pdf", "B-SECRET");
    await bucket.put("clients/client-002/uploads/1-b.pdf", "B-UP");
    await bucket.put("quarantine/client-002/2-b.pdf", "B-Q");
    await bucket.put("clients/client-001/deliverables/a-report.pdf", "A-REPORT");
  });
  it("lists only the caller's files", async () => {
    const body = await (await call(req("/api/files", { token: await as(A) }))).json();
    assert.deepEqual(body.deliverables.map((f) => f.name), ["a-report.pdf"]);
    assert.ok(!JSON.stringify(body).includes("b-"));
  });
  it("cannot download B's file by name, nor by smuggling a path or client id", async () => {
    const t = await as(A);
    assert.equal((await call(req("/api/deliverables/b-report.pdf", { token: t }))).status, 404);
    assert.equal((await call(req("/api/deliverables/..%2F..%2Fclient-002%2Fdeliverables%2Fb-report.pdf", { token: t }))).status, 404);
    assert.equal((await call(req("/api/staff/clients/client-002/quarantine", { token: t }))).status, 404);
    const ok = await call(req("/api/deliverables/a-report.pdf", { token: t }));
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), "A-REPORT");
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.match(ok.headers.get("content-disposition"), /^attachment/);
  });
  it("audits the download", async () => {
    await call(req("/api/deliverables/a-report.pdf", { token: await as(A) }));
    const evs = bucket.keys("audit/").map((k) => JSON.parse(new TextDecoder().decode(bucket.m.get(k))));
    assert.ok(evs.some((e) => e.action === "download" && e.clientId === "client-001"));
  });
  it("a disabled client (removed from CLIENTS) is refused at once", async () => {
    env.CLIENTS = JSON.stringify({ "b@client.example.test": "client-002" });
    assert.equal((await call(req("/api/files", { token: await as(A) }))).status, 403);
  });
});

describe("appraiser flow", () => {
  it("client uploads, staff releases and views, staff publishes, client receives", async () => {
    const up = await (await call(req("/api/uploads/in.pdf", { method: "PUT", token: await as(A), type: PDF, body: "IN" }))).json();
    const st = await as(S);
    const q = await (await call(req("/api/staff/clients/client-001/quarantine", { token: st }))).json();
    assert.equal(q.files[0].name, up.stored);
    assert.equal((await call(req(`/api/staff/clients/client-001/release/${up.stored}`, { method: "POST", token: st }))).status, 200);
    const view = await call(req(`/api/staff/clients/client-001/uploads/${up.stored}`, { token: st }));
    assert.equal(await view.text(), "IN");
    const pub = await call(req("/api/staff/clients/client-001/deliverables/appraisal.pdf", { method: "PUT", token: st, type: PDF, body: "DONE" }));
    assert.equal(pub.status, 201);
    const got = await call(req("/api/deliverables/appraisal.pdf", { token: await as(A) }));
    assert.equal(await got.text(), "DONE");
    const actions = bucket.keys("audit/").map((k) => JSON.parse(new TextDecoder().decode(bucket.m.get(k))).action).sort();
    assert.deepEqual(actions, ["download", "publish", "release", "upload", "view"]);
  });
  it("staff cannot act on an unknown client id, and clients cannot use staff routes", async () => {
    const st = await as(S);
    assert.equal((await call(req("/api/staff/clients/client-999/quarantine", { token: st }))).status, 404);
    assert.equal((await call(req("/api/staff/clients/..%2Fx/quarantine", { token: st }))).status, 404);
  });
});
