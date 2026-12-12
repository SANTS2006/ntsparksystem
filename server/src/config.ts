import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  APP_ORIGIN: z.string().url().default(process.env.NODE_ENV === "production" ? "https://ntsparksystem.onrender.com" : "http://localhost:5173"),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  WEB_DIST: z.string().default("../web/dist"),
  DATABASE_URL: z.string().default(""),
  SESSION_SECRET: z.string().min(16),
  OTP_PEPPER: z.string().min(16),
  SMS_PROVIDER: z.string().default("console"),
  SMS_API_KEY: z.string().default(""),
  SMS_SENDER_ID: z.string().default(""),
  BREVO_API_KEY: z.string().default(""),
  BREVO_SENDER_EMAIL: z.string().default(""),
  BREVO_SENDER_NAME: z.string().default("Transport Park Platform"),
  MONIME_ACCESS_TOKEN: z.string().default(""),
  MONIME_SPACE_ID: z.string().default(""),
  MONIME_WEBHOOK_SECRET: z.string().default(""),
  MONIME_ENVIRONMENT: z.enum(["test","live"]).default("test"),
  SMS_API_URL: z.string().default(""),
  SMS_AUTH_HEADER: z.string().default("Authorization"),
  SMS_AUTH_SCHEME: z.string().default("Bearer"),
  SMS_BODY_TEMPLATE: z.string().default("{\"to\":\"{{to}}\",\"from\":\"{{sender}}\",\"message\":{{message}}}"),
  ADMIN_ROUTE_TTL_SECONDS: z.coerce.number().default(900),
  ADMIN_IDLE_TIMEOUT_SECONDS: z.coerce.number().default(600),
  ADMIN_MAX_SESSION_SECONDS: z.coerce.number().default(28800),
  ADMIN_FIVE_CLICK_WINDOW_MS: z.coerce.number().default(2500),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const config = parsed.data;
if (parsed.data.NODE_ENV === "production") { // fail closed on an insecure production setup
  const bad: string[] = [];
  if (!parsed.data.APP_ORIGIN.startsWith("https://")) bad.push("APP_ORIGIN must be https");
  if (parsed.data.SESSION_SECRET.length < 32) bad.push("SESSION_SECRET must be at least 32 characters");
  if (parsed.data.OTP_PEPPER.length < 32) bad.push("OTP_PEPPER must be at least 32 characters");
  if (!parsed.data.DATABASE_URL) bad.push("DATABASE_URL is required");
  if (bad.length) { console.error("Unsafe production configuration:", bad.join("; ")); process.exit(1); }
}
export const isProd = config.NODE_ENV === "production";
