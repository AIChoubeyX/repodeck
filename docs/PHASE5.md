# Generate a repository presentation

## Run locally

Install both workspaces. The website uses the existing free-only Groq transport and model constants from cli/src/ai, so keep cli/node_modules available during the web build. Use Node 24.12+ for the website. The CLI also supports Node 22.

```powershell
cd C:\Desktop\repodeck
$env:Path = "$PWD\.repodeck-local\runtime\node_modules\node-win-x64\bin;$env:LOCALAPPDATA\Author Software\nvm\installs\v22.23.3;$env:Path"
cd cli
npm.cmd ci
npm.cmd run build
cd ..\web
npm.cmd ci
npm.cmd run build
npm.cmd start -- --hostname localhost
```

For development use npm.cmd run dev instead of build and start. Stop an existing preview on port 3000 before starting another. Follow [website setup](PHASE3.md) for Firebase, the local environment allowlist and Supabase keys. Never put service secrets in the CLI or NEXT_PUBLIC variables. AI is off by default.

### One-time command installation

This Windows workstation already has an approved user-only launcher. Restart the entire terminal application or VS Code to inherit PATH. Check `Get-Command repodeck` or `where.exe repodeck`. The launcher under %LOCALAPPDATA%\RepoDeck\bin points to a specific Node executable and this checkout's compiled cli/dist/index.js. Inactive NVM shims and npm's unsigned PowerShell shim were unreliable in fresh shells. The launcher uses a .cmd file. No machine PATH, profile or execution policy changes are needed.

On another Windows machine, build the CLI, activate a working Node installation, review cli/scripts/install-windows.ps1 and run it only if you approve adding the launcher directory to your user PATH and your execution policy permits it. It refuses to overwrite a different launcher. Review and replace it when moving the checkout or switching Node installations. To uninstall, remove the RepoDeck launcher and only its directory entry from the user PATH. On Unix use npm link in cli after building. There is no published npm package.

From the repository root in an interactive terminal run:

```sh
repodeck init
```

Check the server, match the browser ID, approve the account, review the exact JSON and type SEND only if authorized. Ctrl+C or declining cancels. The server defaults to localhost:3000. For a trusted HTTPS origin use --server. See [device protocol](PHASE4.md). The advanced scan and analyze commands remain separate. For local inspection only, run `repodeck init --audit <new-private-output-file>`. Use a private output path outside the inspected tree. Audit mode exits before browser or network activity and refuses to overwrite an existing file.

## Repository selection and consent

Standalone scan retains its original priorities and caps of 100 selected files, 128 KiB per file and 1 MiB total. Traversal respects nested ignore rules and skips links, dependency directories, generated outputs and suspected secrets. Discovery counts regular files in traversed directories, not every file on disk.

Previously init counted files fitting four provider-sized batches of at most 4,500 estimated input tokens each. It displayed that count as selected. Now init ranks eligible files using safe local metadata, dependency links, entry points, route, export, training and data-processing signals. Diminishing priority for repeated module paths gives other subsystems a turn. Exact duplicate contents are deprioritized. A second bounded selection uses the same safety checks. Local deterministic analysis skips the provider prompt budget while keeping the scan byte ceiling, filtering and deduplication. Provider limits for advanced analyze are unchanged. A large generated tree or unconventional naming can still bias the heuristics.

The v2 extension is an optional metrics object on the existing strict transfer schema. It carries eligible, excluded, selected, analyzed and partial counts, module labels, warnings, a category per finding and up to 12 relative static import edges. The scanner extracts up to 40 distinct evidence-backed labels with one representative path and line each. Entry points and manifest hints are observations. Imports describe static dependencies, never runtime call order. Relative paths and symbol names can be sensitive even after filtering. No raw source, README prose, descriptions copied from manifests or source excerpts are transferred. The 48 KiB device endpoint limit remains in effect. Server-side project context and generated documents persist until removed under the respective ownership policies. Deleting a deck removes its document, while project context remains.

Older connected projects are readable with reduced diagnostics. Reconnect to obtain v2 coverage. A different selected snapshot can create a separate project. Inspect the destination before generating. A draft already attached to the snapshot opens directly without another debit.

## Database checkpoint

The owner reports the first two migrations are already applied. Do not replay them. Fresh installations use this order.

1. [Profiles and initial credits](../supabase/migrations/202612200001_profiles_and_credits.sql)
2. [Projects and device sessions](../supabase/migrations/202612210001_workspace.sql)
3. [Generation requests and documents](../supabase/migrations/202612210002_generation.sql)

In the intended Supabase project, open SQL Editor → New query. Before step 3 verify the first two schemas and check for existing objects.

```sql
select to_regclass('public.profiles'), to_regclass('public.credit_accounts'),
       to_regclass('public.credit_ledger'), to_regclass('public.presentations'),
       to_regclass('public.projects'), to_regclass('public.generation_requests'),
       to_regclass('public.presentation_documents');
```

Expect the first five present and last two null on an existing Phase 4 installation. If the project or state differs, reconcile before changing anything. Back up the database, paste the complete third migration including BEGIN and COMMIT, and run once. Verify two RLS-enabled tables, true for the server and false for the browser roles.

```sql
select relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace
and relname in ('generation_requests','presentation_documents');
select has_function_privilege('service_role',oid,'EXECUTE') as server,
       has_function_privilege('anon',oid,'EXECUTE') as anonymous,
       has_function_privilege('authenticated',oid,'EXECUTE') as browser
from pg_proc where oid='public.generation_action(text,text,uuid,uuid,jsonb)'::regprocedure;
```

A failed migration transaction can be rolled back. For a post-commit issue, stop generation, preserve the ledger and drafts, and apply a reviewed forward fix or restore a consistent backup. Never drop populated tables or manually replay debits. Never run web/tests SQL in a hosted project.

For acceptance, use a disposable authorized test account and a synthetic repository. Connect fixtures/next, choose five slides, inspect the findings, select deterministic generation and confirm one credit. Reopen the dashboard, refresh the draft, check the same slides and verify a single debit. These operations write hosted data. The following read-only query checks active draft consistency without exposing content. Expect no rows.

```sql
select p.id from public.presentations p
left join public.presentation_documents d on d.presentation_id=p.id
left join public.credit_ledger l on l.user_id=p.owner_id and l.idempotency_key='generation:'||p.id::text
where p.status='draft' and (d.presentation_id is null or l.amount is distinct from -1
or jsonb_array_length(d.body->'slides') is distinct from p.slide_count);
```

## Generation, credits and recovery

The Node POST /api/v1/generate handler checks exact origin, JSON, custom header, fetch metadata, session, a streamed 8 KiB limit and a process-local 40 requests/minute backstop. The service validates the presentation UUID, request UUID, review and credit consent, free template, mode and configuration. It loads the project inside a verified-owner database reservation. The browser cannot submit slides, ownership, costs or arbitrary evidence. Each accepted request follows prepare, plan, optional wording, compose, validate and save synchronously. The UI shows work in progress until the response, with no background promises. A host must allow time for the provider and database round trips.

A locked credit account and partial unique index allow one active reservation per owner. The reserved slot holds one eligible credit without changing the displayed balance. Ten accepted reservations per rolling 24 hours, including failures, are allowed per account. The application admits two simultaneous generations per process. An expired hold becomes unusable after 90 seconds and is reaped on the next mutation. A finish checks the owner, current configuration timestamp, live reservation, document identity, count and free template. The document insert, draft transition, ledger entry, debit and saved status commit atomically. The ledger key is unique per presentation. A retry of a saved request cannot charge again. On failure the service releases the reservation. After network ambiguity refresh before retrying. A crash relies on expiration. Failed AI requests never trigger automatic deterministic generation.

Reading and reopening a draft is free even at zero balance. Deletion does not refund the credit. Editing and export are future operations included in the original generation credit. The proposed ₹49 pack for ten credits remains unavailable. No checkout exists.

## Content and rendering

The planner groups source observations into sections, favors distinct supported areas and adjusts the introduction and emphasis by purpose. It omits unsupported problem statements and metrics. Excessive counts return a request for fewer slides or richer evidence. Small projects can produce intentionally sparse decks. Review remains necessary, especially for declared dependencies and automatically inferred module labels.

Version 1 documents contain project and presentation IDs, configuration, generation mode, timestamps, revision, evidence and ordered slides. Each slide owns typed, positioned elements, a background, layout, notes and evidence IDs. The schema checks globally unique slide/element IDs, valid references, finite bounds, color and style fields, and a 400,000-byte serialized limit with a separate 512 KiB PostgreSQL ceiling. Logical coordinates start at the top left on 1600 × 900 or 1200 × 900 canvases. SVG is the current viewer. The document stays independent of SVG, Fabric and export libraries.

Developer Minimal uses editorial space and large numbering. Midnight Terminal uses monospaced labels and a dark diagram grid. Modern Corporate uses split panels and geometric bands. Cards and import diagrams use local shapes. Images are reserved for a future authorized asset resolver. Dashboard rename changes the library display title while retaining the original generated slide text.

## AI gate and proposed live acceptance

The website reuses the CLI Groq HTTP client, existing model allowlist and eligibility checks. The shared error class is isolated to avoid pulling scanner runtime dependencies into generation. No new provider or npm package is required. Website configuration deliberately excludes the CLI's root provider credentials. Only after approval and confirmation of an unbilled free account may the server operator configure REPODECK_SLIDE_AI=true, GROQ_FREE_ONLY=true and GROQ_API_KEY privately and restart. Each user must additionally choose AI mode and explicitly consent. Gemini is unused here and its CLI restrictions are unchanged.

Only a compact section plan, purpose, headings, items and evidence IDs are sent. Treat repository strings as inert data. The model can reorder sections and provide headings and presenter cues. Section coverage, exact evidence IDs, allowed vocabulary and unsupported claim patterns are validated. This conservative contract can reject helpful paraphrases and cannot guarantee semantic truth. Technical observations and layout remain deterministic. Review before use.

One request per presentation, no retries, no automatic model fallback, 20-second timeout, 6,000 estimated input ceiling using a conservative UTF-8 byte count plus 256, 1,800 completion tokens including reasoning. Routing uses openai/gpt-oss-20b through eight slides and openai/gpt-oss-120b above eight. Groq caps are three calls per minute and twelve per 24-hour window per process. Rate-limit responses trigger a cooldown. Restarts and multiple replicas can reset or multiply process quotas. A free-tier flag cannot verify billing. Do not enable paid accounts.

Proposed synthetic-only test, one five-slide attempt per fixture using Groq openai/gpt-oss-20b. Estimates use the local tokenizer plus framing margin. Recalculate if input changes.

| Fixture | Estimated input | Conservative request estimate | Completion ceiling |
| --- | ---: | ---: | ---: |
| fixtures/next | 378 | 1,290 | 1,800 |
| fixtures/backend | 354 | 1,240 | 1,800 |
| fixtures/benchmark/ml | 361 | 1,249 | 1,800 |

Maximum three requests, 18,000 combined estimated input ceiling and 5,400 completion tokens. Target maximum spend ₹0 with a confirmed unbilled account. Stop on quota, billing uncertainty or missing approval. Evaluate each talk for meaningful progression, faithful wording, precise evidence, legibility, useful diagram choices, repetition, validation and one-credit persistence. No real repository is included.

## Verification and next milestone

Run npm test, npm run lint and npm run typecheck from cli, then the same commands from web. Run node scripts/test-postgres.mjs from web on Windows with PostgreSQL 18 installed. Build cli first. The harness creates a temporary SCRAM-protected loopback cluster, exercises the real compiled CLI with a synthetic approval, generates and reloads a deterministic draft through a local SQL adapter, then stops the database. Run npm run test:browser against localhost:3000 with Chrome installed. Production browser checks cover signed-out routes and rejection. Protected screens use isolated synthetic account data. The template tests also render documents made by the actual planner from synthetic CLI scans.

Phase 6 should implement authorized revision-checked document saves, conflict resolution, debounced autosave, asset ownership, edit history, selection, direct text/shape editing and undo. Preserve stable IDs and evidence metadata. Avoid mutation of the source snapshot when a deck is edited. Keep export completion distinct from draft generation. No editing, uploads, payments or export are enabled here.
