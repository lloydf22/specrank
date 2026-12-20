import fs from "fs/promises";
import path from "path";

/**
 * Minimal object storage for proctoring media. Supabase Storage (private bucket) when configured;
 * otherwise a local folder in development; otherwise disabled (callers continue without archival).
 * Objects are never exposed publicly: admins fetch them through an authenticated proxy route.
 */
const BUCKET = process.env.SUPABASE_PROCTOR_BUCKET || "proctor";
const LOCAL_DIR = path.join(process.cwd(), ".proctor-data");

const supabase = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};

/**
 * Auth headers for Supabase's REST API. The legacy service_role key is a JWT and goes in both headers. The newer
 * "sb_secret_..." keys are not JWTs and are sent only as `apikey`.
 */
export function supabaseAuthHeaders(key: string): Record<string, string> {
  return key.startsWith("sb_") ? { apikey: key } : { Authorization: `Bearer ${key}`, apikey: key };
}

export type StorageMode = "supabase" | "local" | "disabled";
export function storageMode(): StorageMode {
  if (supabase()) return "supabase";
  return process.env.NODE_ENV === "development" ? "local" : "disabled";
}

/** Paths are `<sessionId>/...`; reject anything that could escape. */
function safePath(p: string) {
  if (!/^[A-Za-z0-9_\-./]+$/.test(p) || p.includes("..")) throw new Error("Invalid storage path.");
  return p;
}

export async function putObject(objectPath: string, bytes: Buffer, contentType: string): Promise<boolean> {
  safePath(objectPath);
  const mode = storageMode();
  if (mode === "supabase") {
    const { url, key } = supabase()!;
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${objectPath}`, {
      method: "POST",
      headers: { ...supabaseAuthHeaders(key), "Content-Type": contentType, "x-upsert": "true" },
      body: new Uint8Array(bytes),
    });
    if (!res.ok) throw new Error(`Storage upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return true;
  }
  if (mode === "local") {
    const file = path.join(LOCAL_DIR, objectPath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
    return true;
  }
  return false;
}

export async function getObject(objectPath: string): Promise<Buffer | null> {
  safePath(objectPath);
  const mode = storageMode();
  if (mode === "supabase") {
    const { url, key } = supabase()!;
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${objectPath}`, {
      headers: supabaseAuthHeaders(key),
    });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }
  if (mode === "local") return fs.readFile(path.join(LOCAL_DIR, objectPath)).catch(() => null);
  return null;
}

/** Removes every stored object for a session (`<sessionId>/...`: baseline, snapshots, video chunks). Throws if anything could not be removed. */
export async function deleteSessionObjects(sessionId: string): Promise<void> {
  safePath(sessionId);
  const mode = storageMode();
  if (mode === "local") {
    await fs.rm(path.join(LOCAL_DIR, sessionId), { recursive: true, force: true });
    return;
  }
  if (mode !== "supabase") return;

  const { url, key } = supabase()!;
  const headers = { ...supabaseAuthHeaders(key), "Content-Type": "application/json" };

  // The list endpoint is one level deep: folders come back with a null id, so walk them.
  const files: string[] = [];
  const walk = async (prefix: string) => {
    for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${url}/storage/v1/object/list/${BUCKET}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ prefix, limit: 1000, offset }),
      });
      if (!res.ok) throw new Error(`Storage list failed (${res.status}).`);
      const entries = (await res.json()) as Array<{ name: string; id: string | null }>;
      for (const e of entries) {
        if (e.id === null) await walk(`${prefix}/${e.name}`);
        else files.push(`${prefix}/${e.name}`);
      }
      if (entries.length < 1000) break;
    }
  };
  await walk(sessionId);

  for (let i = 0; i < files.length; i += 100) {
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ prefixes: files.slice(i, i + 100) }),
    });
    if (!res.ok) throw new Error(`Storage delete failed (${res.status}).`);
  }
}
