import { config } from "../config.js";

/** Provider-independent SMS port. Add an adapter and select it via SMS_PROVIDER. */
export interface SmsProvider { send(toE164: string, text: string): Promise<void>; }

const consoleSms: SmsProvider = {
  // Dev only. Logs that a message was sent, NEVER its body (bodies may contain OTPs).
  async send(to) { console.log(`[sms:console] message queued to ${to.slice(0, 4)}***`); },
};

/** Generic HTTPS SMS gateway adapter, configured purely by env (SMS_API_URL, SMS_AUTH_*, SMS_BODY_TEMPLATE with {{to}} {{sender}} {{message}}).
 *  Use it for any vendor with a JSON POST API; add a dedicated adapter via registerSmsProvider when a vendor needs more. */
const httpSms: SmsProvider = {
  async send(to, text) {
    if (!config.SMS_API_URL) throw new Error('SMS_API_URL not configured');
    const body = config.SMS_BODY_TEMPLATE.replace('{{to}}', () => to).replace('{{sender}}', () => config.SMS_SENDER_ID).replace('{{message}}', () => JSON.stringify(text));
    const r = await fetch(config.SMS_API_URL, { method: 'POST', headers: { 'content-type': 'application/json', [config.SMS_AUTH_HEADER]: `${config.SMS_AUTH_SCHEME} ${config.SMS_API_KEY}`.trim() }, body });
    if (!r.ok) throw new Error(`SMS gateway error ${r.status}`);
  },
};
const adapters: Record<string, SmsProvider> = { console: consoleSms, http: httpSms };
export const registerSmsProvider = (name: string, p: SmsProvider) => { adapters[name] = p; };
const sms = (): SmsProvider => {
  const p = adapters[config.SMS_PROVIDER];
  if (!p) throw new Error(`SMS provider '${config.SMS_PROVIDER}' has no adapter registered`);
  return p;
};

export const sendSms = (to: string, text: string) => sms().send(to, text);

/** Brevo transactional email (https://developers.brevo.com/reference/sendtransacemail). */
export async function sendEmail(to: string, subject: string, html: string, attachments?: { name: string; content: Buffer }[]) {
  if (!config.BREVO_API_KEY) { console.log(`[email:disabled] BREVO_API_KEY unset; skipped email to ${to.split("@")[1]}`); return; }
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": config.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { email: config.BREVO_SENDER_EMAIL, name: config.BREVO_SENDER_NAME }, to: [{ email: to }], subject, htmlContent: html, ...(attachments?.length ? { attachment: attachments.map((a) => ({ name: a.name, content: a.content.toString("base64") })) } : {}) }),
  });
  if (!r.ok) throw new Error(`Brevo error ${r.status}`);
}
