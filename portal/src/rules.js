// Upload rules and key handling. Settings, not scattered literals.

export const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;

// extension -> accepted content types. Office formats and PDF and common images.
export const ALLOWED = {
  pdf: ["application/pdf"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  heic: ["image/heic"],
  doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  txt: ["text/plain"],
};

const CLIENT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const isClientId = (s) => typeof s === "string" && CLIENT_ID.test(s);

/** Safe base name: letters, digits, dot, dash, underscore; allow-listed extension. Else null. */
export function cleanName(raw) {
  if (typeof raw !== "string") return null;
  let name;
  try {
    name = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (name.length === 0 || name.length > 100) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) return null;
  if (name.includes("..")) return null;
  const ext = name.split(".").pop().toLowerCase();
  if (!name.includes(".") || !(ext in ALLOWED)) return null;
  return name;
}

export function typeMatches(name, contentType) {
  const ext = name.split(".").pop().toLowerCase();
  const base = String(contentType || "").split(";")[0].trim().toLowerCase();
  return ALLOWED[ext]?.includes(base) ?? false;
}

export const keys = {
  quarantine: (id, name) => `quarantine/${id}/${name}`,
  upload: (id, name) => `clients/${id}/uploads/${name}`,
  deliverable: (id, name) => `clients/${id}/deliverables/${name}`,
};
