# Terminal-first workspace

RepoDeck starts a new configuration from a local repository. A returning user can reopen a saved configuration from the dashboard. The former sample is isolated from the product flow. This milestone does not generate slides, upload source files, charge credits or export documents.

## Hosted checkpoint

The owner verified Google sign-in. The configured Supabase Data API returned HTTP 404 with PGRST202 for a read-only read_member lookup using a synthetic UID and PGRST205 on zero-row reads of profiles, credit_accounts and credit_ledger. The API schema also exposed none of these names. This explains the warning. The API cannot distinguish an unapplied migration from pointing to a different project or stale schema metadata. See [PostgREST errors](https://docs.postgrest.org/en/stable/references/errors.html). The server now reports selected schema and permission codes without identity details. No hosted mutations were performed during implementation.

1. Compare the project in Supabase with SUPABASE_URL in web/.env.local privately. Open SQL Editor → New query and run the following read-only check.

```sql
select to_regclass('public.profiles'), to_regclass('public.credit_accounts'),
       to_regclass('public.credit_ledger'),
       to_regprocedure('public.read_member(text)'),
       to_regprocedure('public.initialize_member(text,text,text,text)');
```

2. If all five are null in the correct project, paste and run the entire [profile and credits migration](../supabase/migrations/202612200001_profiles_and_credits.sql) once. Stop if only some objects exist. Inspect their definitions and reconcile before applying any SQL. If all exist, check that public is exposed to the Data API, check service_role grants using [the Phase 3 checks](PHASE3.md), then refresh PostgREST metadata with `notify pgrst, 'reload schema';` if needed. Do not drop existing profiles or disable RLS.
3. Sign out and back in to trigger initialization. Verify the balance on /account and repeat login. Check for missing accounts, duplicate grants and unexpected amounts with the following query. A healthy installation returns zero rows. Confirm the intended user actually appears in the Table Editor. A newly initialized user should have three available credits.

```sql
select p.id from public.profiles p
left join public.credit_accounts a on a.user_id=p.id
left join public.credit_ledger l on l.user_id=p.id and l.transaction_type='welcome'
group by p.id,a.user_id
having a.user_id is null or count(l.id)<>1 or sum(l.amount)<>3;
```

4. Only after the first checkpoint passes, inspect and run [the workspace migration](../supabase/migrations/202612210001_workspace.sql) once in the same SQL Editor. It requires the Phase 3 schema. Confirm three rows with RLS enabled and both function signatures present.

```sql
select relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace
and relname in ('projects','presentations','cli_sessions');
select to_regprocedure('public.device_action(text,uuid,text,text,jsonb)'),
       to_regprocedure('public.workspace_action(text,text,uuid,jsonb)');
```

Do not run web/tests SQL on a hosted project. Neither the configuration nor the CLI contains any need for Supabase Auth. Firebase remains the only sign-in provider. Keep the credential JSON, root .env and web/.env.local private. See [website setup](PHASE3.md) for the allowlist and Google domain setup.

## Local setup and acceptance

Use Node 24.12+ and npm. In this checkout the optional PowerShell PATH prefix below selects the local Node runtime. Use one terminal for web and another for the CLI. Stop any previous localhost preview before starting another on port 3000.

```powershell
cd C:\Desktop\repodeck
$env:Path = "$PWD\.repodeck-local\runtime\node_modules\node-win-x64\bin;$env:Path"
cd web
npm.cmd ci
npm.cmd run dev
```

The configured site URL must exactly match the browser origin. Visit http://localhost:3000/dashboard and select New presentation. The /new guide links back to drafts. The CLI remains unpublished.

```powershell
cd C:\Desktop\repodeck\cli
npm.cmd ci
npm.cmd run build
npm.cmd link
cd ..\fixtures\next
repodeck.cmd init
```

Alternatively, skip npm link and run `node C:\Desktop\repodeck\cli\dist\index.js init` from the fixture. On Bash or Zsh use `repodeck init` after linking. The current server uses the configured database, so even a synthetic connection makes hosted writes. Only proceed after setup and approval.

1. Start with the synthetic project. Check the origin and full connection ID, sign in if prompted and confirm the correct Google account. Reject once to test denial. Try again and approve. Press Enter at the terminal prompt to cancel before transferring. No new project should appear.
2. Run again, approve in the browser, review the exact terminal JSON and verify the email. Type SEND only when authorized. The project page should show evidence from the fixture. Save the configuration, close the tab, reopen from the dashboard, rename it and reconnect the same snapshot. Check for one configuration and an unchanged balance.
3. In another account verify the first project's URL and presentation ID grant no access. Test deletion with a disposable configuration. Deletion removes the presentation configuration while retaining the project context. Reconnecting that snapshot creates a fresh configuration.
4. For real repository testing, first obtain explicit permission for that repository and destination. Open its root via VS Code → Terminal → New Terminal and repeat the same steps. Review all filenames, titles and metadata before typing SEND. Cancel if anything is sensitive. The transfer is all-or-nothing. A lost response can follow a successful write. Check the dashboard before reconnecting.

## Architecture and protocol

```text
CLI scan → prepare → deterministic basic report → local preview
  │ private device POST          browser public ID → Firebase login
  │                                      ↓ explicit account decision
  └─ poll → terminal consent → cli-sessions → device_action
                                                ↓ atomic commit
Next dashboard / playground → projects → workspace_action → projects + presentations
Next authenticated changes → presentations ────────┘
                     users → read_member → profiles + credit_accounts
```

- The existing CLI scan and analyze commands are unchanged. Init uses the scanner's exclusions, secret filters and deterministic ranking without invoking an AI provider. The CLI validates a bare trusted HTTPS origin, permitting HTTP only on localhost or 127.0.0.1. Its default is http://localhost:3000. Custom origins use --server. Configure TLS at the trusted deployment boundary before remote use.
- This is an application-specific device flow informed by [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628), with a single transfer instead of an OAuth bearer token. The CLI creates a 256-bit private random value. POST /api/v1/cli sends it in the JSON body. The backend stores its SHA-256 digest and issues a public random UUID. Session lifetime is ten minutes. Only the public ID appears in the browser URL. No project data is included in start, poll or cancel.
- /connect/[id] verifies a revocation-aware Firebase session, preserving only strictly validated continuation paths through login. The browser must match the terminal ID and approve or reject. Approval shares the verified account email with the initiating terminal. The device obtains no account-wide credentials. Compare the email and server before sending anything. Never approve an unsolicited link.
- The CLI polls every five seconds for at most 108 attempts. Cancellation is best effort, with expiry after a crash. Invalid, expired or consumed sessions fail closed. A database row lock serializes decisions. The private secret and approved state are required for the one-time exchange. Project upsert, initial configuration and session consumption commit together. Expired session records are pruned opportunistically one day after expiration on subsequent starts.
- Cookie mutations use exact origin, JSON, custom header, same-site checks and verified Firebase UID. Device requests reject browser Origin and Cookie headers and redirect following is disabled in the CLI. Request limits are 48 KiB for device messages and 8 KiB for workspace changes. Per-process limits per minute are 30 starts, 600 device requests and 120 mutations per member endpoint. These counters are shared across users and reset on restart. Persistent quotas, abuse monitoring and TLS enforcement at ingress are required before wider release.
- PostgreSQL RLS and revoked direct table grants limit access. Only the trusted server role among application roles can execute the two security-definer functions. Each browser operation derives identity from verified claims. Database operations resolve that UID to a profile, scope reads and changes by owner, and enforce a composite owner/project foreign key. The service key is privileged and must never be sent to a client.
- The strict transfer schema allows a short display name, filtered snapshot fingerprint, language/framework labels, files analyzed versus files discovered and up to 40 ranked deterministic group titles. Each includes one relative path and starting line. These are local observations with potentially partial coverage. They do not verify runtime behavior. The CLI approval covers transfer only. Future generation needs separate review of content. Filters cannot identify every sensitive business name or secret. Context is untrusted and must never be executed.
- Projects are unique per owner and prepared snapshot fingerprint. Changes to analyzed content can create a new project. Identical prepared files can resolve to the same project even in different folders. One presentation per project is supported. The dashboard counts configuration records in All, with distinct draft and completed filters. Only configuration is created now. No fabricated thumbnail, slide count or history is shown. Purchased credits are zero under the current free-only policy. Saving configuration is explicit, with last-write-wins behavior.
- The repository page displays ranked findings, coverage, transfer status and evidence. It persists title, subtitle, slide count, purpose, font, template and aspect. Generation stays unavailable. Zero credits still permit access.

## Verification commands

From cli run `npm.cmd test`, `npm.cmd run lint` and `npm.cmd run typecheck`. Build cli before running the database harness. From web run `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build` and `node scripts/test-postgres.mjs`. The latter requires Windows PostgreSQL 18 installed in the default directory and creates a fresh loopback cluster with simulated Supabase roles under .repodeck-local. Run `npm.cmd start -- --hostname localhost` and in another web terminal `npm.cmd run test:browser` with Chrome installed.

Local verification included 85 CLI tests, nine backend tests, 13 Chrome tests, both builds and strict checks. The SQL runner tests 12 concurrent initializations, six concurrent approvals, expiry, cancellation, rejection, replay, wrong secrets, owner isolation, reconnect, saves, rename, deletion, RLS, permissions and rollback. A compiled CLI fixture used a simulated approval and local psql adapter. Production browser checks covered public pages, signed-out redirects, logout and invalid requests. Protected interactions used synthetic members and mocked requests at 1440, 820 and 390 pixels. These checks do not exercise a live Google-to-PostgREST transfer. Screenshots are ignored locally under .repodeck-local/phase4.

## Phase 5 and future contracts

Intelligence should preserve ranked local observations, AI provenance, rejected explanations, coverage and source references from [the intelligence contract](../INTELLIGENCE.md). Require user review and approval before using supported content. Generation needs a durable idempotent job with explicit generating and failed states. Successful generation creates a draft. Reserve one available credit atomically per owner and request, finalize once on success, release once on failure and prevent retries or concurrency from exceeding the balance. At zero credits deny only new generation. Connection, configuration, editing, draft saves, exports and repeated downloads remain free. Deletion never refunds a successful generation.

Billing must validate signatures and deduplicate webhook events. The proposed ₹49 ten-credit pack and premium duration remain undecided. Entitlements must be verified by the backend on all premium operations. Track purchased and free balances separately before accepting purchases.

Keep presentation JSON independent of the renderer. Evaluate Fabric.js during the editor milestone. Use a top-left origin, 1600 × 900 logical units for 16:9 or 1200 × 900 for 4:3. Size and position use the same units, with stable IDs and explicit ordering. Map fractions of the canvas to PPTX slide dimensions in EMUs or PDF points with the appropriate origin transform. Example future document:

```json
{
  "version": 1, "revision": 7, "width": 1600, "height": 900,
  "template": "Developer Minimal",
  "slides": [{"id":"s1","layout":"title","elements":[
    {"id":"e1","type":"shape","shape":"rectangle","x":60,"y":100,"width":12,"height":80,"style":{"fill":"#7755EE"}},
    {"id":"e2","type":"text","text":"Overview","x":96,"y":100,"width":750,"height":80,"style":{"family":"Inter","size":54,"weight":700}},
    {"id":"e3","type":"image","assetId":"a1","x":930,"y":110,"width":560,"height":420,"style":{"fit":"contain"}}
  ]}],
  "assets":[{"id":"a1","mime":"image/png","ref":"owner-scoped-object-id"}]
}
```

The editor should support double-click text editing, text boxes, formatting, selection, movement, resizing, image removal, upload, clipboard paste, drop replacement, slide reorder, duplication, deletion, layout changes and undo/redo. Assets must enforce ownership and validate media. Debounce saves after edits, display saving/saved/error state, flush on navigation, keep recoverable local changes on failure and condition writes on the expected revision. Offer conflict resolution for stale clients. Restore the latest authorized draft on reopen. Mark completion only after a successful export. The exports module should preserve editable PPTX elements and produce faithful PDF output.

Templates should define typography, palette, spacing, layout rules, visual motifs and image placement for title, content, architecture, stack and conclusion slides. Free directions are Developer Minimal, Midnight Terminal and Modern Corporate. Premium candidates include Bento Studio, Editorial Pro, Blueprint, Pitch Deck Pro and Research Modern. Current selections store names only.
