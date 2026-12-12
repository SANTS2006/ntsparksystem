# Deploying to Render — `ntsparksystem`

URL: https://ntsparksystem.onrender.com — one web service; the Express server also serves the React app.

1. Push the repo to GitHub/GitLab. In Render: **New → Blueprint**, pick the repo (it reads `render.yaml`).
2. Fill every `sync: false` variable in the dashboard (copy from `server/.env`; do not commit them). `SESSION_SECRET` and `OTP_PEPPER` must be ≥ 32 chars in production or the server refuses to start. `DATABASE_URL` must be the `tpms_app` (non-bypass) role.
3. Database (once, from your machine, with `DIRECT_URL` = owner): `npx prisma migrate deploy`, then apply `prisma/rls.sql` and `prisma/rls_helpers.sql`. Migrations are NOT run on Render start, so a deploy can never alter the schema by itself.
4. **Monime**: set the webhook to `https://ntsparksystem.onrender.com/api/v1/webhooks/monime` and put its signing secret in `MONIME_WEBHOOK_SECRET`.
5. **Google sign-in**: Google Cloud Console → APIs & Services → OAuth consent screen, then Credentials → OAuth client ID (Web). Authorised redirect URI: `https://ntsparksystem.onrender.com/api/v1/auth/google/callback`. Put the client id/secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. The button appears automatically once both are set.
6. Brevo: verify the sender address/domain used in `BREVO_SENDER_EMAIL`.

Notes: all e-mail, ticket, QR, reset and payment-return links use `APP_ORIGIN`. Google sign-in never bypasses MFA (users with two-step on must use password + code) and is refused for platform admins. Use a paid instance: a sleeping free instance delays webhooks and the background jobs.
