# Development Status
Updated: 2026-12-11. Stack: React+TS+Tailwind (web/), Express+TS+Prisma (server/), Neon PostgreSQL. No Docker.

## Completed (compiles; unit-tested where noted)
- Server skeleton: env validation, Helmet/CSP, CORS allowlist, origin check, rate limits, central error handler.
- Crypto helpers: 6-char OTP, 6-digit route code, AES-GCM, HMAC (4 unit tests pass).
- OTP service: hashed storage, expiry, attempts, cooldown, hourly cap, one-time consume.
- Passenger registration (email/phone/both), E.164 + country validation, Argon2id, enumeration-safe responses, login with progressive lockout, sessions (HttpOnly cookie + in-memory CSRF token), logout / logout-all.
- Platform admin: five-click route-code issuing, 404-uniform route guard, bound cookie, TTL, login = password + TOTP, idle timeout revoking session AND route code, single concurrent session, platform RBAC, park create/list, audit logging.
- Provider-independent SMS port (console adapter only) and Brevo email sender.
- Prisma schema (identity, tenancy, vehicles, trips, seats, bookings, tickets, payments, ledger, audit, admin sessions); `prisma/rls.sql` (RLS policies, append-only ledger/audit); `withTenant()` helper; `seedAdmin.ts`.
- Web: Vite app, public home with live trip search, hidden five-click zone, admin login page.

- Booking + seats: park-scoped vehicle/location/trip creation (tenant from verified membership, RLS via withTenant, vehicle clash check, auto-generated seats); public seat map; passenger booking creates PENDING booking + 10-min atomic seat hold (price from DB, BigInt math); idempotent confirmAndIssueTickets (to be called only after verified payment); releaseExpiredHolds. Public SELECT RLS policies added.

- Tickets: public verify endpoint (no PII), PDF with QR (QR holds only an unguessable URL), atomic staff redemption (one-time).
- Hold-release job (per tenant, idempotent, 60s interval) + expires stale PENDING bookings.
- Monime (per docs.monime.io, caph.2025-08-23): checkout-session creation (server-side, DB price, idempotency key), webhook with raw-body HMAC (t=…,v1=base64 of `${t}_${body}`, 300s replay window), event persistence/dedupe by event.id, server-side re-fetch of the session + reference/amount check before confirming, idempotent ledger SALE + ticket issue. Mismatches are audited, never marked paid. Paid-after-hold-expiry is audited for manual refund.
- POS: shifts (open/close/review, DB-enforced one open shift per cashier), idempotent cash sales (clientRef), cashier attribution, ledger entries, SMS ticket link (best effort), own-only transaction history for cashiers, cash refunds (manager+, independent Refund + reversing ledger, original payment kept).
- Web: seat picker with polling, sign-in page, booking result with ticket download, ticket verify page.

- Cashier POS screen (/park/:slug/pos, staff sign-in at /<park-slug>/login): shift open/close, trip + seat picker, passenger/phone/email, discount (cashier ≤10%, manager ≤100%, reason required), cash-received confirmation, retry-safe clientRef, 80mm printable receipt.
- Receipts endpoint, discounts, ticket delivery by SMS + Brevo email with dedupe, encrypted destinations, backoff retries via job, staff resend.
- Generic HTTP SMS adapter (SMS_PROVIDER=http + SMS_API_URL/AUTH/BODY_TEMPLATE) — vendor not chosen; dedicated adapter via registerSmsProvider.
- Passenger registration screen (country → calling code, email/phone/both, 6-char code verify, resend).
- Monime refunds: the official API (caph.2025-08-23 OpenAPI) has NO refund endpoint or refund event. Implemented as PENDING_PROVIDER request (booking REFUND_PENDING, seats freed); finance pays out via Monime and confirms with provider reference, which then writes the reversing ledger entry. Never shown as refunded before confirmation.

- Manifests: per-trip derived from tickets; summary (capacity/booked/boarded/available/paid/unpaid/cargo); phone numbers hidden from roles without manifest.manage; boarding / no-show; locked from DEPARTED; post-departure corrections need manifest.correct + reason and are audited; ticket QR redemption also marks BOARDED and is blocked after departure.
- Trip lifecycle state machine (departure control, optimistic transition, vehicle ON_TRIP, PENDING_CLEARANCE after completion, explicit clearance endpoint, cancel releases seats).
- Cargo: receive (non-negative validated, capacity vs vehicle cargoKg, separate from seats), list, cash payment via ledger CARGO_SALE counted in the cashier's shift close. Web: /park/:slug/trips/:id/manifest (print, search, board, status buttons, cargo form).

- Staff assignment (TripStaff): managers assign park drivers/conductors to trips; drivers/conductors see only assigned trips (list, manifest, exports) and conductors can board assigned trips; phones hidden from them. Trip list screen (/park/:slug/trips) with date filter + assign.
- Exports: manifest and cargo as PDF/XLSX/CSV (CSV/XLSX formula-injection neutralised, exact money formatting, audited).
- Reports (/park/:slug/reports, report.view): overview KPIs, daily sales, payment methods, cashier performance + shift discrepancies, vehicle performance, popular routes, trip history; JSON/CSV/XLSX/PDF; date range; web screen with bars-in-table.

- Charts: dependency-free SVG bar charts on the reports screen (grouped for daily sales, single series elsewhere).
- Reports added: incidents, driver/conductor trip history, expenses (net of reversals), popular destinations. Passenger history: GET /bookings/mine (own bookings across parks) + /my-bookings screen.
- Incidents: assigned drivers/conductors (or managers) report DELAY/BREAKDOWN/ACCIDENT/OTHER per trip (audited), shown in manifest screen.
- Expenses: append-only (reversal rows, ledger EXPENSE/REVERSAL entries), /park/:slug/expenses.
- Scheduled reports: daily/weekly/monthly emailed as CSV/XLSX/PDF attachments via Brevo; job claims runs by compare-and-set (no double send).
- Staff: park admins create/invite staff (owner-only for PARK_ADMIN; no ownership/platform grants), activation link (72h, single use, hashed), resend, suspend (revokes sessions), /park/:slug/staff.
- Password reset (enumeration-safe, 30 min single-use link, revokes all sessions, notification), authenticator-app MFA for any user (setup/verify/disable, login step-up), suspicious-login notice for new device/IP.

- TOTP replay protection (per-user last accepted time-step, compare-and-set) on all second-factor checks; 10 single-use recovery codes (hashed, shown once, regenerate with password+code) usable at login and platform admin login/reset.
- Change email/phone: password re-auth, OTP to the NEW contact, unique-checked, other sessions revoked, notice to the OLD contact.
- Platform admin: invite flow (SUPER_ADMIN only, never grants SUPER_ADMIN; invitee sets password AND enrols MFA before activation, gets recovery codes), password reset (route code + emailed 15-min token + second factor; revokes all sessions), suspend admins, park status control, audit log viewer, masked global user search, cross-tenant stats/transactions via explicit read-only withPlatform() RLS policy, integration health (booleans only).
- Platform admin UI (/<code>/login|forgot|reset|accept-invite|dashboard|parks|admins|users|transactions|audit|settings): role-aware, client idle logout mirroring server, CSRF recovered after refresh via rotating /me.

- Platform admins can now turn their own MFA off (password + current authenticator/recovery code; signs out all admin sessions, emails a notice, audited) and back on. Admins without MFA sign in with password only — an explicit, owner-requested trade-off; consider re-enforcing MFA for SUPER_ADMIN.
- Legal + contact: About, Privacy, Terms, Refund, Cancellation, Payment, Cookie pages (server-side template drafts clearly labelled "not lawyer-reviewed" until an admin publishes a version; admin editor with versioning + audit), FAQ and How-it-works pages, footer navigation, contact form (country → calling code, category, honeypot + minimum-time check, 5/hour rate limit, phone validated) and admin inbox with NEW/READ/RESOLVED.

- File uploads (Cloudflare R2 / any S3-compatible): server-side upload with content sniffing (JPEG/PNG/WebP/PDF only; SVG/HTML rejected), per-purpose size/type limits, server-generated keys, private bucket + 60s signed URLs, tenant-scoped permission per purpose (vehicle/driver/staff photos, ID + vehicle documents, park logo, receipts), public vehicle photos/logo via /files/public/:id, soft delete, audit, reusable FileUpload component with progress, vehicle image shown in search.
- Contact form attachment (claimed once; orphans deleted by job), platform inbox download (signed URL, audited) and email replies (stored, delivery status, HTML-escaped).
- Legal review workflow: public pages show 'pending legal review' until an admin publishes a version with a lawyer attestation (name + jurisdiction); any edit clears it; readiness count in Integrations; LEGAL_REVIEW_CHECKLIST.md. A lawyer still has to review the text — software cannot do that.

- Upload hardening: images are decoded and RE-ENCODED with sharp (EXIF/GPS and embedded payloads dropped, auto-rotate, ≤2400px, decompression-bomb limit); every upload is scanned by ClamAV (clamd INSTREAM) when CLAMAV_HOST is set; UPLOAD_SCAN=required fails closed (503) when no scanner answers, optional (default) stores as UNSCANNED; infections are rejected and audited. PDFs cannot be safely re-encoded and rely on the scan.
- Fleet screens (/park/:slug/fleet, /fleet/:id): register with make/model/year/expiries, photo + document upload with progress, status management (guards: not while on trip / open trips), expiry alerts (≤30d/expired), append-only maintenance log, lifetime history (trips, passengers, gross revenue, maintenance spend), post-trip clearance button.
- Staff screens (/park/:slug/staff/:userId): photo, driving-licence + expiry alert, emergency contact, notes, restricted ID-document uploads (all audited).
- Frontend recovers the CSRF token after a page refresh via /auth/me.

- Seat-layout editor (vehicle page): row/column grid with aisles, custom labels (e.g. A1), presets, saves capacity; blocked while the vehicle has open trips; each trip snapshots the layout at creation, so edits never affect existing trips/bookings; the passenger seat picker renders the real layout.
- Park settings (/park/:slug/settings): logo upload (public, re-encoded), tagline, brand colour, contact details, receipt footer; merged into tenant settings through a strict allow-list; public GET /public/parks/:slug. (Branding is stored/served but not yet applied to the passenger site theme or PDF receipts.)
- Park dashboard (/park/:slug): today's sales (online vs cash), bookings, departures with seat fill, fleet status, attention alerts (cash discrepancies, refunds awaiting provider, expiring vehicle documents); refreshes every 30s.

- Branding applied: ticket PDFs (brand band, logo, tagline, contact footer), cashier receipts (logo, address, phone), ticket emails (heading colour), passenger search results (logo + park colour) and the seat-picker page (header, colour, reserve button), ticket verification page data. Colours are only ever emitted as strict #RRGGBB; logos are converted to PNG for PDFs (pdfkit cannot embed WebP) and cached.
- Park time zone setting (IANA, default Africa/Freetown): the dashboard's "today" now uses the park-local day (DST-safe, tested).

- Park-local days everywhere: public trip search matches a date against each park's own time zone (decision: a departure belongs to the date printed on its park's board; no-date search = next 24h); reports, exports, overview and scheduled reports use park-local day boundaries (daily-sales groups by local day, timestamps shown in park time, expenses by local date); report subtitles show the local range.
- Branded ticket PDF generated and structurally checked (single A5 page, valid PDF). Visual check by eye still pending: no PDF rasteriser on this machine.

- Reconciliation (/park/:slug/reconciliation; owner/admin/accountant via reconcile.manage): (1) live read-only integrity checks over a park-local range: paid-but-unconfirmed bookings, confirmed-but-unpaid, missing/mismatched SALE ledger entries, stuck online payments (with a 'Re-check with provider' button that re-verifies the Monime session through the same verified settlement path as the webhook), refunds awaiting payout >3 days, cashier shifts needing review. (2) Provider statement CSV import: flexible headers, exact money parsing, matches by checkout-session id or booking reference, flags amount/status mismatches, money missing on either side and duplicates; discrepancies become OPEN items resolved once with a mandatory note (audited, never deleted).
- Reconciliation never changes money automatically. The statement format is generic CSV (Monime's real export format is unverified: please test with an actual export).

- Refund desk (/park/:slug/refunds): look up a booking, request a Monime refund (seats released, booking REFUND_PENDING), list awaiting-payout refunds with age warnings, confirm payout with provider reference + amount. Controls: confirmer must differ from requester (owner may self-confirm), amount must match, provider reference can't be reused, nothing is 'refunded' until confirmed. Cash refunds stay at the POS.
- Database: initial Prisma migration generated offline (prisma/migrations/20261211000000_init, 38 tables) but NOT applied. rls.sql must be run manually after migrating (it needs the tpms_app role). Monime docs list no dashboard export; GET /v1/payments (id, status, reference, amount.value minor units) is documented but its link to our booking reference is unverified, so the CSV importer stays generic.

- LIVE on Neon (verified this session): migrations applied (init + backup_runs); tpms_app non-bypass role created and rls.sql applied; runtime DATABASE_URL uses tpms_app, DIRECT_URL (owner) is for migrations/backups only. Live integration tests (npm run test:db) prove tenant isolation, no-context denial, WITH CHECK on cross-tenant writes and append-only ledger.
- File storage moved to Neon Object Storage (files-sdk; bucket "uploads", private, 60s signed URLs); verified with a real upload/list/read/signed-URL/delete. Cloudflare S3 uploads code and S3_* vars removed.
- Backup & recovery on Cloudflare R2: daily encrypted (AES-256-GCM) gzip snapshot of all tables + copy of uploaded files, manifest + checksum, retention pruning, super-admin Backups page (run now / verify), CLI restore into an EMPTY database (npm run restore), runbook in docs/RECOVERY.md. Backup->verify->tamper detection->restore (incl. bigint-exact money) verified on the live Neon DB with an in-memory target. NOT yet verified against real R2: R2_* values are empty in .env.
- BACKUP_ENCRYPTION_KEY was generated into .env: copy it to a password manager; without it backups cannot be read.

- Live Monime check (MONIME_ENVIRONMENT=live, nothing was paid): checkout session created for real (redirect to checkout.monime.io returns 200, success/cancel URLs and SLE 100-minor line item correct), status endpoint, and webhook security verified: bad signature 401, stale timestamp 401, validly signed 'completed' event for an UNPAID session returns 200 but is NOT marked paid (re-fetch mismatch audited). NOT verified: a real completed payment (needs someone to pay in Monime's hosted page) and webhook delivery from Monime to a public URL.
- Bugs found and fixed by running against the live database: (1) lookups by booking reference / ticket token / user / due schedules were blind under RLS: now SECURITY DEFINER helpers (prisma/rls_helpers.sql, applied) return only a tenant id, then data is read inside withTenant(); (2) PaymentEvent.processedAt could not be updated (column-level GRANT added to rls.sql); (3) interactive transactions timed out at 5s over the network (now 30s).
- Booking result page now handles success-pending, cancelled-return (Pay now / choose seats), expired/failed, refund states and slow confirmation.
- Super admin seeded (newtontambasam602@gmail.com, SUPER_ADMIN, TOTP enrolled). Authenticator setup link is in server/admin-totp-setup.txt (gitignored): scan it, then DELETE the file.
- Setup order for a new database: prisma migrate deploy, create tpms_app role, run prisma/rls.sql, then prisma/rls_helpers.sql.

## Not started (pending)
Remaining: finance-only reports (settlements, outstanding balances), support tickets, system settings UI, park staff dashboard landing page, OpenAPI, SSE, integration tests (need DB), refund confirmation UI, SMS vendor-specific adapter.

## Known gaps / bugs
- Raw SQL in reports.ts and all new routes are type-checked only; run against Postgres before trusting.
- Migrations NOT generated or applied (no Neon credentials yet); schema not yet validated against a live DB.
- `withTenant` + RLS written but unused by any tenant route yet; composite FKs only partly modelled.
- Monime: OpenAPI confirms GET session returns reference, metadata, lineItems.data[].price.value (minor units), status. NOT yet exercised against a real test-mode checkout (needs MONIME_* credentials) — do this first.
- Monime payment id for reconciliation is linked only via orderNumber (not stored yet).
- POS UI hard-codes country SL for phone parsing; refund-confirm UI and delivery-history UI not built.
- Payment/webhook/POS flows are untested against a real DB or Monime.
- Public search does not yet filter by departure/destination text; no pagination.
- Route-code table needs a cleanup job for expired rows.
- PaymentEvent/ledger have no writers yet.

## Required credentials
Optional hardening: CLAMAV_HOST / CLAMAV_PORT (ClamAV daemon), UPLOAD_SCAN=required for production.
DATABASE_URL, DIRECT_URL (Neon); SESSION_SECRET, OTP_PEPPER; BREVO_API_KEY + sender; SMS provider key + adapter; MONIME_ACCESS_TOKEN, MONIME_SPACE_ID, MONIME_WEBHOOK_SECRET; R2/S3 keys. See `server/.env.example`.

## Tests
Passed (86): crypto, booking helpers + mocked hold race, Monime webhook signature (replay/tamper/secret), cash-drawer maths. Real concurrency test needs a DB. Server `tsc` and web `tsc` + `vite build` clean.
Failed: none. **Not yet written:** tenant isolation, OTP flow, booking concurrency, POS, payments, admin route/MFA integration tests (need a database).

## Local setup
1. `cd server && cp .env.example .env` and fill Neon URLs + secrets.
2. `npx prisma migrate dev --name init`, then apply `prisma/rls.sql` (create the non-owner `tpms_app` role first).
3. `SEED_EMAIL=... SEED_PASSWORD=... npx tsx src/seedAdmin.ts` and scan the TOTP URI.
4. `npm run dev` in `server/` and in `web/`.

## Security TODO
Run RLS under the non-owner role; add CSRF to unauthenticated endpoints beyond origin check; suspicious-login notices; MFA enrol/recovery; malicious upload scanning; cookie `__Host-` prefixes in prod.

## UI redesign (in progress)
- Design system: tokens in web/src/index.css (@theme), kit in web/src/ui/ (kit.tsx buttons/cards/badges/modal/drawer/confirm/dropdown/toasts/skeleton/reveal; forms.tsx all field types; DataTable.tsx; charts.tsx; Auth.tsx), app frame in web/src/layout/ (Shell = collapsible sidebar + mobile drawer + breadcrumb top bar + jump-to-page search + profile menu; Frames = public / park / hidden-admin frames).
- Redesigned: public navbar+footer, home, sign-in, platform-admin shell + overview + all admin tables, park shell + park dashboard. Other park screens (POS, trips, fleet, staff, reports, refunds, reconciliation, expenses, settings, booking flow, register/forgot/reset) sit inside the new shell and inherit global input/table/scrollbar styling, but their page bodies still use the older markup and should be migrated to the kit one module at a time.
- Not built (no backend support): notification dropdown (no in-app notifications API), global data search.
- Verified: tsc clean, production build OK, public pages viewed in browser. Not browser-verified: signed-in park and admin screens.
- Update: POS and Trips rebuilt on the kit (stepper cards, seat map, currency fields, confirm dialog for closing a shift). Register rebuilt. All other park/admin/auth screens restyled via a class-level pass (buttons, inputs, cards, badges, alerts, skeletons) but keep their layouts. Notification bell shows real "needs attention" items (park: shift discrepancies, refunds awaiting provider, expiring vehicle docs; admin: refunds awaiting payout), not a message inbox. Native confirm() prompts remain in fleet/refunds/staff/admin-MFA.
- Update: confirm()/prompt() replaced by promise dialogs (ask/askText in ui/kit). Park search: GET /parks/:slug/search?q= (bookings, tickets, trips, vehicles, staff; per-role sections) wired into the top-bar box. Not tested signed-in.
- Deployment: render.yaml (service ntsparksystem), SPA served by Express, CSP/HSTS/permissions headers, https redirect, prod config guard, Google OIDC sign-in (PKCE+state+nonce). See docs/DEPLOY_RENDER.md. Not tested against real Google or Render.

## UI/UX overhaul II (Dec 2026)
Done: glass auth template (login/register/forgot/reset/activate + platform admin), two-step platform login (`/login/check` then TOTP), light/dark theme, notifications (bell, page, detail; park + platform), logo loader, custom validation, footer, feedback (trip ratings, concerns, website; park + platform inboxes), profile page (avatar, name, password, email/phone change with code), add-park modal with administrator, staff roles modal, DataTable with search/filter/CSV/Excel/PDF on fleet, staff, expenses, bookings, manifest, reports, parks, admins.
Deployment note: new migration `20261212000000_notifications_feedback` + `rls.sql` must be applied on every environment (applied to the Neon dev DB already).
Caveats: `services/notify.ts` sendEmail/sendSms were rewritten after an accidental overwrite — verify Brevo email + SMS live. Staff/park-admin emails carry an activation link, never a plaintext password. Not browser-tested: admin pages (two-step login, add-park modal, admin feedback), profile/avatar, notification dropdown, exports, Google sign-in.

## Spaces, roles, email template (Dec 2026)
- Multi-role spaces: `User.customerActive`, `Session.activeSpace` (migration 20261213000000_spaces_roles, applied). `requirePerm` honours only the ACTIVE role; `/account/switch`, `/account/spaces`, `/account/customer/activate`. Sidebar role switcher; customer space at `/me`.
- All e-mail goes through `emailLayout()` (services/notify.ts); park-origin mail uses `parkBrand()`.
- Platform admin profile at `/<code>/profile` (reuses /account handlers). Contrast fixed via `.on-dark` scope; brand colours from the logo.
- Not browser-tested while signed in: switcher, customer space, admin profile, e-mail rendering (no live send).
