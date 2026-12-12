import "dotenv/config";
import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["test/integration/**/*.itest.ts"], testTimeout: 300_000, env: { SESSION_SECRET: process.env.SESSION_SECRET ?? "integration-test-session-secret-0000", OTP_PEPPER: process.env.OTP_PEPPER ?? "integration-test-otp-pepper-000000" } } });
