# ZENAI — production readiness checklist

This checklist reflects the repository state inspected on 2026-12-30. A green GitHub Actions run validates repository tests and local smoke checks; it does not prove that Supabase, AI providers, Payme, or a public deployment work.

## 1. Environment separation

Use separate Supabase projects and provider credentials for staging and production.

Required backend variables:
- `NODE_ENV=production`
- `PORT=3000` (or the port supplied by the host)
- `ALLOWED_ORIGIN=https://<your-real-domain>` — do not leave the wildcard default in production
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY`
- `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`

Optional module variables:
- Image: `IMAGE_PROVIDER`, `IMAGE_BASE_URL`, `IMAGE_MODEL`, `IMAGE_SIZE`, `IMAGE_API_KEY`
- Video: `VIDEO_PROVIDER=fal`, `VIDEO_MODEL`, `VIDEO_API_KEY`
- 3D video: `VIDEO3D_PROVIDER=fal`, `VIDEO3D_MODEL`, `VIDEO3D_API_KEY`
- Payme: `PAYMENT_PROVIDER=payme`, `PAYME_MERCHANT_ID`, `PAYME_KEY`, `PAYMENT_CALLBACK_URL`

Never place `SUPABASE_SECRET_KEY`, provider keys, or `PAYME_KEY` in browser configuration, committed files, screenshots, or chat messages.

## 2. Supabase staging setup

1. Create a dedicated staging project.
2. Run `supabase/schema.sql` in that project's SQL Editor.
3. Configure Auth email settings and the site's allowed redirect URLs.
4. Set staging URL and keys only in the backend host's environment variables; set the publishable key and API base in the frontend's `config.js`.
5. Check RLS and database security findings before adding real users.

Run local checks:
```bash
npm ci
npm test
npm run smoke
npm run test:integration
```

The integration test may create and delete a temporary Auth user. Run it only against a disposable staging project, never production.

## 3. Deployment gates

Do not announce production readiness until all of these have passed against the deployed staging service:

- `GET /health`: expected `ok: true` and `supabaseConfigured: true`.
- `GET /api/status`: verify each module's readiness and investigate every item in `missing`.
- Register, sign in, sign out, and session refresh work in the browser.
- A new account receives FREE / 250; a 251st monthly reservation is rejected.
- A failed AI request refunds its reserved usage; successful requests consume one unit.
- Image, video, and 3D video requests work with the configured provider and return usable media.
- Payme sandbox callbacks pass authentication, amount/order validation, cancellation, and duplicate-callback tests. Confirm Premium / 1,500 is activated exactly once.
- Verify browser CORS from the intended domain and ensure no secret appears in browser network responses or built assets.
- Verify host restart/deploy, logs, backups, and a custom domain with HTTPS.

## 4. Known limits to account for

- The current CI workflow is green for the latest checked commit, but it does not run a real Supabase integration test without staging credentials.
- The server's in-memory request-rate buckets reset on restart and are not shared across multiple instances. Keep a single instance for the prototype or move rate limiting to a shared store before horizontal scaling.
- Monthly usage is stored in Supabase and reserved through a database function; this is separate from the in-memory per-minute API rate limit.
- Provider model availability, quota, billing, and output policy must be checked in each provider account. A configured key alone does not prove that a model can generate successfully.

## 5. Current project decisions

- FREE: 250 units per month.
- PREMIUM: 29,000 UZS per month, 1,500 units per month. The SQL schema and migration `supabase/migrations/20270102_premium_expiry.sql` grant one month from successful payment; expired Premium is downgraded to FREE on the next usage reservation. Automatic recurring billing is not implemented, so renewal requires a new checkout.
- For an existing Supabase project, apply the Premium expiry migration after the original schema. For a fresh project, `supabase/schema.sql` already contains the expiry logic.
- Keep production launch blocked until the staging gates above are evidenced by real test results.
