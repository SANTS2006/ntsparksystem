// Usage: SEED_EMAIL=you@x.com SEED_PASSWORD=... npx tsx src/seedAdmin.ts   → prints the TOTP URI ONCE.
import argon2 from "argon2";
import { authenticator } from "otplib";
import { prisma } from "./db.js";
import { encrypt } from "./crypto.js";
const email = process.env.SEED_EMAIL?.toLowerCase(), pw = process.env.SEED_PASSWORD;
if (!email || !pw || pw.length < 12) { console.error("Set SEED_EMAIL and SEED_PASSWORD (>=12 chars)"); process.exit(1); }
const secret = authenticator.generateSecret();
const u = await prisma.user.create({ data: { fullName: "Super Administrator", email, emailVerified: new Date(), passwordHash: await argon2.hash(pw, { type: argon2.argon2id }), isPlatform: true, platformRole: "SUPER_ADMIN" } });
await prisma.mfaMethod.create({ data: { userId: u.id, secretEnc: encrypt(secret), verifiedAt: new Date() } });
console.log("Scan in an authenticator app:\n" + authenticator.keyuri(email, "TransportPlatform", secret));
await prisma.$disconnect();
