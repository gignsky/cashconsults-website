// Append-only audit trail: one new R2 object per event, never rewritten.
// Holds who, what, when. Never file contents. Never goes to console logs.

export async function audit(bucket, event) {
  const at = new Date().toISOString();
  const key = `audit/${at.slice(0, 10)}/${at}-${crypto.randomUUID()}.json`;
  await bucket.put(key, JSON.stringify({ at, ...event }), {
    httpMetadata: { contentType: "application/json" },
  });
}
