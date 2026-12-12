// CSRF token lives in memory only (never localStorage); the session itself is an HttpOnly cookie.
let csrf = "";
export const setCsrf = (t: string) => { csrf = t; };
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { credentials: "include", ...init,
    headers: { "content-type": "application/json", ...(csrf ? { "x-csrf-token": csrf } : {}), ...(init.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? "Request failed"), { status: r.status, body });
  return body as T;
}

/** multipart upload with progress (fetch cannot report upload progress). Sends the in-memory CSRF token + session cookie. */
export function uploadFile<T>(path: string, file: File, fields: Record<string, string> = {}, onProgress?: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const fd = new FormData(); Object.entries(fields).forEach(([k, v]) => fd.append(k, v)); fd.append("file", file); // file last so text fields arrive first
    const x = new XMLHttpRequest(); x.open("POST", `/api/v1${path}`); x.withCredentials = true; if (csrf) x.setRequestHeader("x-csrf-token", csrf);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => { let b: any = {}; try { b = JSON.parse(x.responseText); } catch { /* non-JSON */ } x.status >= 200 && x.status < 300 ? resolve(b as T) : reject(Object.assign(new Error(b.error ?? "Upload failed"), { status: x.status })); };
    x.onerror = () => reject(new Error("Network error")); x.send(fd);
  });
}
