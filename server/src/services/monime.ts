import { createHmac } from "node:crypto";
import { config } from "../config.js";
import { safeEqual } from "../crypto.js";

// Docs: https://docs.monime.io — Base /v1, Bearer token (token selects test/live), Monime-Space-Id, Idempotency-Key, Monime-Version.
const BASE = "https://api.monime.io/v1";
const VERSION = "caph.2025-08-23";
const headers = (extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${config.MONIME_ACCESS_TOKEN}`, "Monime-Space-Id": config.MONIME_SPACE_ID, "Monime-Version": VERSION, "Content-Type": "application/json", ...extra,
});
export const monimeConfigured = () => !!(config.MONIME_ACCESS_TOKEN && config.MONIME_SPACE_ID && config.MONIME_WEBHOOK_SECRET);

export async function createCheckoutSession(o: { idempotencyKey: string; name: string; reference: string; currency: string; amountMinor: bigint; successUrl: string; cancelUrl: string; metadata: Record<string, string> }) {
  const r = await fetch(`${BASE}/checkout-sessions`, { method: "POST", headers: headers({ "Idempotency-Key": o.idempotencyKey }), body: JSON.stringify({
    name: o.name.slice(0, 150), reference: o.reference, successUrl: o.successUrl, cancelUrl: o.cancelUrl, metadata: o.metadata,
    lineItems: [{ type: "custom", name: o.name.slice(0, 150), quantity: 1, price: { currency: o.currency, value: Number(o.amountMinor) } }],
  }) });
  if (!r.ok) throw new Error(`Monime create session failed (${r.status})`);
  const j: any = await r.json();
  if (!j?.result?.id || !j?.result?.redirectUrl) throw new Error("Unexpected Monime response");
  return { id: j.result.id as string, redirectUrl: j.result.redirectUrl as string };
}

/** Server-side re-fetch: we never trust the webhook body (or the browser) alone for payment state. */
export async function getCheckoutSession(id: string): Promise<any> {
  const r = await fetch(`${BASE}/checkout-sessions/${encodeURIComponent(id)}`, { headers: headers() });
  if (!r.ok) throw new Error(`Monime get session failed (${r.status})`);
  return (await r.json() as any).result;
}

/** monime-signature: "t=<unix>,v1=<base64 HMAC-SHA256 of `${t}_${rawBody}`>"; 300s past / 60s future tolerance. */
export function verifyWebhook(rawBody: Buffer, header: string | undefined, secret = config.MONIME_WEBHOOK_SECRET, now = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split(/=(.*)/s).slice(0, 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return false;
  const skew = now / 1000 - t;
  if (skew > 300 || skew < -60) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}_`).update(rawBody).digest("base64");
  return safeEqual(expected, parts.v1);
}
export const signForTest = (raw: string, t: number, secret: string) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}_${raw}`).digest("base64")}`;
