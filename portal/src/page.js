// The minimal portal page. No inline script or style, so the CSP can stay strict.
export const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cash Consulting client portal</title>
<link rel="stylesheet" href="/app.css"></head>
<body><main>
<h1>Client portal</h1>
<p id="who"></p>
<section id="client" hidden>
  <h2>Send a document</h2>
  <p>PDF, images, Word or Excel, up to 25 MB. Documents are held for review before the appraiser opens them.</p>
  <input type="file" id="file"> <button id="send">Upload</button>
  <p id="status" role="status"></p>
  <h2>Your documents</h2><ul id="uploads"></ul>
  <h2>Your appraisals</h2><ul id="deliverables"></ul>
</section>
<section id="staff" hidden><p>Appraiser access is through the staff API (see portal/README.md).</p></section>
</main><script src="/app.js"></script></body></html>`;

export const CSS = `body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f6f5f2;color:#1c1c1c}
main{max-width:40rem;margin:2rem auto;padding:0 1rem}li{margin:.25rem 0}button{padding:.4rem 1rem}`;

export const JS = `const $ = (id) => document.getElementById(id);
const H = { "X-Portal": "1" };
async function load() {
  const me = await (await fetch("/api/me", { headers: H })).json();
  $("who").textContent = me.role === "client" ? "Signed in." : "Signed in as appraiser.";
  if (me.role !== "client") { $("staff").hidden = false; return; }
  $("client").hidden = false;
  const f = await (await fetch("/api/files", { headers: H })).json();
  fill("uploads", f.uploads, null);
  fill("deliverables", f.deliverables, "/api/deliverables/");
}
function fill(id, items, base) {
  const ul = $(id); ul.replaceChildren();
  for (const it of items) {
    const li = document.createElement("li");
    if (base) { const a = document.createElement("a"); a.href = base + encodeURIComponent(it.name); a.textContent = it.name; li.append(a); }
    else li.textContent = it.name + (it.pending ? " (awaiting review)" : "");
    ul.append(li);
  }
}
$("send").addEventListener("click", async () => {
  const file = $("file").files[0]; if (!file) return;
  $("status").textContent = "Uploading...";
  const r = await fetch("/api/uploads/" + encodeURIComponent(file.name), { method: "PUT", headers: { ...H, "Content-Type": file.type }, body: file });
  $("status").textContent = r.ok ? "Received." : "Not accepted (type, size or name).";
  load();
});
load();`;
