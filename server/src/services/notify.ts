import { prisma } from "../db.js";

export type NoteIn = { title: string; body: string; link?: string; kind?: string; tenantId?: string };
/** In-app notification(s). Never throws: a failed notification must not break the business action that caused it. */
export async function notify(userIds: string[], n: NoteIn) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return;
  await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, tenantId: n.tenantId ?? null, kind: n.kind ?? "SYSTEM", title: n.title.slice(0, 160), body: n.body.slice(0, 1000), link: n.link ?? null })) }).catch((e) => console.error("notify failed", e?.message));
}
export const parkManagers = async (tenantId: string) => (await prisma.membership.findMany({ where: { tenantId, status: "ACTIVE", role: { in: ["PARK_OWNER", "PARK_ADMIN", "MANAGER"] } }, select: { userId: true } })).map((m) => m.userId);
export const platformStaff = async () => (await prisma.user.findMany({ where: { isPlatform: true, status: "ACTIVE", platformRole: { in: ["SUPER_ADMIN", "PLATFORM_ADMIN", "SUPPORT"] } }, select: { id: true } })).map((u) => u.id);

/** Shared by the user and platform-admin notification endpoints. */
export const notificationApi = {
  list: async (userId: string, page = 1, size = 20) => {
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: (page - 1) * size, take: size }),
      prisma.notification.count({ where: { userId } }), prisma.notification.count({ where: { userId, readAt: null } })]);
    return { items, total, unread };
  },
  one: async (userId: string, id: string) => {
    const n = await prisma.notification.findFirst({ where: { id, userId } });
    if (n && !n.readAt) await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
    return n;
  },
  readAll: (userId: string) => prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } }),
  remove: (userId: string, id: string) => prisma.notification.deleteMany({ where: { id, userId } }),
};

// ───────── Outbound channels (Brevo e-mail, configurable SMS gateway) ─────────
import { config } from "../config.js";

export type Attachment = { name: string; content: Buffer };
export type EmailBrand = { name: string; logoUrl?: string | null; color?: string; tagline?: string | null; contact?: string | null; space?: string };
const SYSTEM_BRAND = (): EmailBrand => ({ name: "NTS Transport Park Platform", logoUrl: `${config.APP_ORIGIN}/email-logo.png`, color: "#0b4f94", tagline: "Transport parks, made easy", contact: null, space: "system" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const hex = (c?: string) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : "#0b4f94");

/** A park's identity for e-mails sent on its behalf (name, logo, colour, contact). Falls back to the system brand. */
export async function parkBrand(tenantId: string): Promise<EmailBrand> {
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, settings: true } });
    if (!t) return SYSTEM_BRAND();
    const l = await prisma.uploadedFile.findFirst({ where: { tenantId, purpose: "PARK_LOGO", status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true } });
    const s: any = t.settings ?? {};
    return { name: t.name, logoUrl: l ? `${config.APP_ORIGIN}/api/v1/files/public/${l.id}` : null, color: s.brandColor, tagline: s.tagline ?? null, contact: [s.contactPhone, s.contactEmail, s.address].filter(Boolean).join("  ·  ") || null, space: "park" };
  } catch { return SYSTEM_BRAND(); }
}
/** Call-to-action button for use inside an e-mail body. */
export const emailButton = (url: string, label: string, color = "#0b4f94") => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="border-radius:10px;background:linear-gradient(135deg,${hex(color)},#1b8a2e)"><a href="${esc(url)}" style="display:inline-block;padding:13px 28px;font-weight:700;font-size:15px;color:#ffffff;text-decoration:none;border-radius:10px">${esc(label)}</a></td></tr></table><p style="font-size:12px;color:#64748b;margin:0 0 6px">If the button does not work, copy this link into your browser:<br><a href="${esc(url)}" style="color:#0b4f94;word-break:break-all;text-decoration:none">${esc(url)}</a></p>`;

/** The one layout every e-mail goes through: brand header, content card, footer. Table-based + inline styles for mail-client compatibility. */
export function emailLayout(subject: string, body: string, brand: EmailBrand = SYSTEM_BRAND()) {
  const c = hex(brand.color), initials = brand.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const logo = brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name)}" height="44" style="display:block;height:44px;max-width:150px;object-fit:contain;border:0">` : `<div style="width:44px;height:44px;border-radius:12px;background:#fff;color:${c};font:800 18px Arial,sans-serif;line-height:44px;text-align:center">${esc(initials)}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef3f9;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f9;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
<tr><td style="background:linear-gradient(135deg,${c} 0%,#1b8a2e 100%);border-radius:18px 18px 0 0;padding:22px 28px"><table role="presentation" width="100%"><tr><td style="width:1%;padding-right:14px;background:transparent"><div style="background:#fff;border-radius:12px;padding:6px 8px;display:inline-block">${logo}</div></td><td style="color:#fff"><div style="font-size:19px;font-weight:800;letter-spacing:.2px">${esc(brand.name)}</div>${brand.tagline ? `<div style="font-size:12px;opacity:.9;margin-top:2px">${esc(brand.tagline)}</div>` : ""}</td></tr></table></td></tr>
<tr><td style="background:#ffffff;padding:30px 28px 26px;font-size:15px;line-height:1.65;color:#1e293b"><h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:#0f2a4a">${esc(subject)}</h1>${body}</td></tr>
<tr><td style="background:#f8fafc;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 18px 18px;padding:18px 28px;font-size:12px;color:#64748b;line-height:1.6">
<strong style="color:#334155">${esc(brand.name)}</strong>${brand.contact ? `<br>${esc(brand.contact)}` : ""}<br>This is an automated message — please do not reply. Never share your codes or passwords with anyone; we will never ask for them.${brand.space === "park" ? `<br><span style="color:#94a3b8">Sent through the NTS Transport Park Platform on behalf of ${esc(brand.name)}.</span>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Sends via Brevo, wrapped in the branded layout. Throws on failure so queued deliveries can retry. Message bodies are never logged. */
export async function sendEmail(to: string, subject: string, html: string, attachments?: Attachment[], brand?: EmailBrand): Promise<void> {
  if (!config.BREVO_API_KEY) { console.warn("[email] BREVO_API_KEY not set — message not sent"); return; }
  const full = html.startsWith("<!doctype") ? html : emailLayout(subject, html, brand);
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "api-key": config.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: config.BREVO_SENDER_EMAIL, name: brand && brand.space === "park" ? `${brand.name} via ${config.BREVO_SENDER_NAME}`.slice(0, 70) : config.BREVO_SENDER_NAME }, to: [{ email: to }], subject, htmlContent: full,
      ...(attachments?.length ? { attachment: attachments.map((a) => ({ name: a.name, content: a.content.toString("base64") })) } : {}) }) });
  if (!r.ok) throw new Error(`Email provider error ${r.status}`);
}

const jsonInner = (s: string) => JSON.stringify(s).slice(1, -1);
/** Generic HTTP SMS gateway driven by SMS_API_URL / SMS_BODY_TEMPLATE; "console" provider only records that a message would be sent (never its text). */
export async function sendSms(to: string, text: string): Promise<void> {
  if (config.SMS_PROVIDER === "console" || !config.SMS_API_URL) { console.warn(`[sms:console] message to ${to.slice(0, 4)}*** not sent (no gateway configured)`); return; }
  const body = config.SMS_BODY_TEMPLATE.replace("{{to}}", jsonInner(to)).replace("{{sender}}", jsonInner(config.SMS_SENDER_ID)).replace("{{message}}", JSON.stringify(text));
  const r = await fetch(config.SMS_API_URL, { method: "POST", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", [config.SMS_AUTH_HEADER]: `${config.SMS_AUTH_SCHEME} ${config.SMS_API_KEY}`.trim() }, body });
  if (!r.ok) throw new Error(`SMS gateway error ${r.status}`);
}
