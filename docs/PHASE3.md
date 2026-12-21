# RepoDeck Phase 3 handover

The website is one Next.js application with server-side authentication and database access. The existing CLI continues to run independently. The first hosted sign-in and Supabase installation are pending. No live AI calls, repository uploads, payment processing or hosted writes were made.

## Run locally

Use Node 24.12 or newer and npm. This workspace was tested with Node 24.24.0 available locally under `.repodeck-local/runtime/node_modules/node-win-x64/bin`. If the default Node is older, prepend that directory to PATH in the current PowerShell session before entering web.

```powershell
cd C:\Desktop\repodeck
$env:Path = "$PWD\.repodeck-local\runtime\node_modules\node-win-x64\bin;$env:Path"
cd web
node --version
npm.cmd ci
# Only on a fresh checkout with matching IDs, run npm.cmd run setup:env first.
npm.cmd run dev
```

Open http://localhost:3000. This workspace already has an ignored web/.env.local created with approval using --use-admin-project-id. The three website IDs match, Admin credential parsing and Firebase and Supabase configuration validation passed locally. The root .env was preserved. You can skip setup for a public preview. The setup command deliberately stops if project IDs differ. In this workspace the Admin JSON and browser project IDs agree, while the root FIREBASE_PROJECT_ID differs. Confirm the intended project in Firebase Project settings. If the JSON and browser identify the intended project, run `npm.cmd run setup:env -- --use-admin-project-id` instead of the normal setup command. This uses the JSON project ID only for the new website file. Otherwise reconcile the source configuration before running normal setup. Restart the server after configuration changes.

The CLI keeps the root .env. The setup script uses the website allowlist in [setup-env.mjs](../web/scripts/setup-env.mjs), defaults to RepoDeck and localhost, resolves the credential path from the root and exclusively creates ignored web/.env.local. Existing files are preserved. For manual setup use [the placeholder template](../web/.env.example) with an absolute credential path using forward slashes. Keep the Admin JSON outside public assets. The Supabase URL must be the project HTTPS endpoint and the key must be a server secret or legacy service role key. Keep the Firebase Admin ID, credentials path and Supabase values server-only. Only NEXT_PUBLIC values should be safe for browser use. Rebuild after changing public settings because [Next.js embeds these during compilation](https://nextjs.org/docs/app/guides/environment-variables). Never print credentials or copy them into reports.

## Hosted checkpoints for the project owner

1. In Firebase Console open Authentication → Sign-in method, enable Google and select the support email. Under Authentication → Settings → Authorized domains verify localhost is present. Add the exact host for other environments separately. Match the Firebase web application configuration with the same project's service account. Allow browser popups.
2. In the intended Supabase project open SQL Editor → New query. Check for existing tables or functions with the names below. Resolve any conflicts before proceeding. Review and paste the entire [versioned migration](../supabase/migrations/202612200001_profiles_and_credits.sql), including BEGIN and COMMIT, and run once as the database owner. Keep the public schema accessible to the backend Data API. No Supabase Auth configuration is needed. Never run tests/credits.sql on a hosted database.
3. Verify the following read-only checks in SQL Editor. Expect three rows with RLS enabled and no browser write privilege, then two functions with only the server column true among the roles checked.

```sql
select relname, relrowsecurity,
 has_table_privilege('authenticated',oid,'UPDATE') as browser_write
from pg_class where relnamespace='public'::regnamespace
 and relname in ('profiles','credit_accounts','credit_ledger');

select proname, has_function_privilege('service_role',oid,'EXECUTE') as server,
 has_function_privilege('anon',oid,'EXECUTE') as anonymous,
 has_function_privilege('authenticated',oid,'EXECUTE') as browser
from pg_proc where pronamespace='public'::regnamespace
 and proname in ('initialize_member','read_member');
```

4. When ready to create a real profile, start the configured app, open /playground in a private window, continue with Google and verify the return to /playground. Check /account and /dashboard for your Google identity and three credits. Sign out and revisit /account to confirm the login redirect. Sign in again. In SQL Editor check the new account has one welcome row for three credits and the balance remains three. The following query avoids displaying personal details.

```sql
select c.available_credits, count(l.id) as welcomes, sum(l.amount) as granted
from public.credit_accounts c left join public.credit_ledger l
 on l.user_id=c.user_id and l.transaction_type='welcome'
group by c.user_id,c.available_credits;
```

If setup failed, the authenticated UI reports an unavailable balance. Check the server project, database key, API availability and migration, then sign out and back in to retry initialization.

## Architecture and module boundaries

```text
Browser ── Google popup ── Firebase Authentication
   │ ID token once, then HttpOnly session cookie
   ▼
Next.js App Router and /api/v1/auth/session (Node.js)
   ├── auth ── identity validation and Firebase Admin verification
   └── users ── verified UID ── member service ── repository
                 └── credits balance schema        │
                                                   ▼
                                    server-only Supabase client
                                     initialize_member / read_member
                                                   │
                                   profiles ── credit_accounts
                                       └────── credit_ledger
```

Route handlers adapt HTTP and set cookies. The auth service receives an Admin gateway and an initialization callback. The users module enforces authentication, validates returned ownership and maps the member for rendering. Credits owns the nonnegative balance type. The grant and profile share one SQL transaction so no second credit write is needed. Infrastructure in lib handles SDKs, config, redirect policy and request guards. The browser receives no privileged client. See [Firebase session cookies](https://firebase.google.com/docs/auth/admin/manage-cookies), [Supabase keys](https://supabase.com/docs/guides/api/api-keys) and [database functions](https://supabase.com/docs/guides/database/functions).

### Identity and security

- In-memory Google popup sign-in sends an ID token once in a JSON POST. The server checks exact configured Origin, same-origin fetch metadata when supplied, custom request header, JSON type and a streamed 16 KiB limit. It verifies revocation, Google provider, verified email and authentication age under five minutes. The client signs out of Firebase after exchange.
- The five-day session cookie is HttpOnly, SameSite=Lax, Path=/, host-only and Secure with a __Host- prefix in production. Protected pages verify the cookie with revocation checking on every server access. Expired, revoked or unverifiable sessions require sign-in. DELETE uses the same origin and header checks and clears the browser cookie. Logout is local to this browser. A stolen cookie requires administrative revocation or expiry.
- Only /dashboard, /account and /playground are valid next destinations. Each page authenticates before member access. A streamed login redirect may complete after the initial response. A destination confers no ownership.
- Session creation has a shared 60-per-minute process limit. It resets on restart, can throttle unrelated clients and cannot enforce global quotas across processes. Headers restrict framing, object embedding, referrers and browser permissions. The CSP is partial and does not restrict all scripts. Never log tokens, cookies, Admin credentials or database secrets.
- Profiles use UUIDs and unique Firebase UIDs. Email is mutable. A profile upsert serializes competing requests. The account has a nonnegative balance and a restricted foreign key. Only a successful welcome ledger insert increments it by three. A unique per-user idempotency key and partial unique welcome index prevent repeat grants. Failures roll back the transaction. A database failure during exchange returns 202 with an authenticated session. Reads independently validate the UID or show an unavailable state.
- RLS is enabled, direct table grants are revoked and only the server role receives execution rights among application roles. Security-definer functions pin the search path. The privileged role can request other UIDs, so repository arguments must always come from verified identity. The backend rejects mismatched results. No browser UID parameter is accepted.

## Website and scope

The public home includes an interactive example, CLI preview, use cases and FAQ. Pricing describes three free credits and a proposed one-time ₹49 pack for ten more. Login offers Google only. The dashboard displays verified profile details, a monogram, actual balance when available, onboarding and an empty history. Account provides identity and logout. Playground previews a local 16:9 sample with title, subtitle, count, font, theme, thumbnails and slide navigation. Changes are ephemeral. Fonts beyond bundled Inter depend on local availability. Premium locks are illustrative. Generation, export, persisted editing and checkout are planned.

## Verification

From web run `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run typecheck` and `npm.cmd run build`. For production preview run `npm.cmd start -- --hostname localhost`. For offline testing without .env.local set `$env:NEXT_PUBLIC_APP_URL="http://localhost:3000"` before both build and start. In another terminal in web run `npm.cmd run test:browser` with Chrome installed. On Windows with PostgreSQL 18 installed at the default path, `node scripts/test-postgres.mjs` creates a disposable loopback cluster with temporary credentials and simulated Supabase roles, stops it after testing and leaves local files in ignored .repodeck-local. Run CLI tests from cli with `npm.cmd test`.

| Check | Result |
| --- | --- |
| Existing CLI | 80 passed |
| Web backend | 6 passed using mocked Firebase and member data |
| Strict TypeScript, ESLint and production webpack build | Passed |
| Chrome | 8 passed at 1440, 820 and 390 px, including navigation, keyboard focus, protected redirects, CSRF and logout cookie clearing |
| Protected UI | Isolated React components with synthetic member, mocked links and logout. Empty state, unavailable balance, sample edits and navigation passed |
| PostgreSQL 18.3 | 12 concurrent initializations produced one grant and three credits. Repeat login, distinct UIDs, privileges, RLS, negative balance and rollback passed |
| Hosted Google and Supabase | Pending owner configuration and real login |

Screenshots are local under `.repodeck-local/phase3/` with filenames such as home-1440.png and playground-390.png. The protected screenshots use synthetic data.

## Phase 4 contract

Keep the CLI independent. Future cli-sessions must bind a high-entropy, short-lived single-use challenge to the initiating CLI and require explicit browser approval under a verified session. Store a digest, expire and consume atomically, limit retries and reject replay. Never pass bearer tokens through URLs. Projects must check the owner on every read and write, including /playground/[projectId]. Test cross-user isolation and persistent quotas before accepting transfers.

Intelligence should consume the versioned [report contract](../INTELLIGENCE.md) only with user consent. Preserve ranked deterministic findings in full, partial and basic modes. Separate AI explanations, uncertainty, evidence, coverage and rejected explanations. Require review and approval before presentations can generate slides. Themes must check premium rights server-side. Billing needs verified idempotent webhooks and transactional accounting. Debit one credit only on successful generation, release failed reservations, and keep scanning, previews, edits and existing downloads free. Exports must verify ownership. These modules and repodeck init remain future work.

## File inventory and versions

Modified README.md and .gitignore. The following new paths show the website, documentation and database structure. The local-only web/.env.local is ignored. Generated artifacts are excluded.

```text
docs/PHASE3.md
supabase/migrations/202612200001_profiles_and_credits.sql
web/.env.example
web/eslint.config.mjs
web/next.config.ts
web/package-lock.json
web/package.json
web/playwright.config.ts
web/postcss.config.mjs
web/scripts/setup-env.mjs
web/scripts/test-postgres.mjs
web/src/app/(auth)/login/page.tsx
web/src/app/(protected)/account/page.tsx
web/src/app/(protected)/dashboard/page.tsx
web/src/app/(protected)/playground/page.tsx
web/src/app/(public)/page.tsx
web/src/app/(public)/pricing/page.tsx
web/src/app/api/v1/auth/session/route.ts
web/src/app/error.tsx
web/src/app/globals.css
web/src/app/icon.svg
web/src/app/layout.tsx
web/src/app/loading.tsx
web/src/components/dashboard/DeckMark.tsx
web/src/components/dashboard/SampleDeck.tsx
web/src/components/dashboard/Workspace.tsx
web/src/components/dashboard/workspace.module.css
web/src/components/landing/DeckDemo.tsx
web/src/components/landing/Navigation.tsx
web/src/components/landing/Sections.tsx
web/src/components/shared/Brand.tsx
web/src/lib/config/public.ts
web/src/lib/config/schema.ts
web/src/lib/firebase/admin.ts
web/src/lib/firebase/browser.ts
web/src/lib/security/redirect.ts
web/src/lib/security/request.ts
web/src/lib/supabase/server.ts
web/src/modules/auth/GoogleButton.tsx
web/src/modules/auth/LogoutButton.tsx
web/src/modules/auth/identity.ts
web/src/modules/auth/index.ts
web/src/modules/auth/session.ts
web/src/modules/credits/index.ts
web/src/modules/users/index.ts
web/src/modules/users/repository.ts
web/src/modules/users/service.ts
web/tests/backend.test.ts
web/tests/credits.sql
web/tests/site.spec.ts
web/tests/workspace.spec.ts
web/tsconfig.json
```

Direct dependencies are pinned. The lockfile records transitive versions.

### Runtime

- next 16.5.3
- react 19.3.1
- react-dom 19.3.1
- @fontsource-variable/inter 5.3.2
- lucide-react 1.94.0
- firebase 13.5.1
- firebase-admin 14.7.0
- @supabase/supabase-js 2.120.1
- server-only 0.0.1
- zod 4.6.7

### Development

- @tailwindcss/postcss 4.3.5
- tailwindcss 4.3.5
- postcss 8.5.35
- typescript 5.9.3
- @types/node 22.20.8
- @types/react 19.3.4
- @types/react-dom 19.3.0
- eslint 9.39.5
- eslint-config-next 16.5.3
- prettier 3.10.3
- tsx 4.23.16
- @playwright/test 1.66.1
- esbuild 0.28.2
