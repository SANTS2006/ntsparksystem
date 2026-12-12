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
/** Sends via Brevo. Throws on failure so queued deliveries can retry. Message bodies are never logged. */
export async function sendEmail(to: string, subject: string, html: string, attachments?: Attachment[]): Promise<void> {
  if (!config.BREVO_API_KEY) { console.warn("[email] BREVO_API_KEY not set — message not sent"); return; }
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "api-key": config.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: config.BREVO_SENDER_EMAIL, name: config.BREVO_SENDER_NAME }, to: [{ email: to }], subject, htmlContent: html,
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
