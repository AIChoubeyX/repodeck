# RepoDeck

Start with the [presentation generation guide](docs/PHASE5.md) for setup, migration order, consent, credit accounting and testing. Run `repodeck init` from your repository after installing the CLI. The [workspace guide](docs/PHASE4.md) covers the device protocol. Draft editing and PDF and PowerPoint downloads are available in the playground.

## Editor setup

Apply pending SQL files in Supabase SQL Editor in filename order. For a Phase 5 database, run `supabase/migrations/202612220001_slide_edits.sql` once, then `supabase/migrations/202612230001_editor_assets.sql` once. Skip any migration already installed. The latter adds a private table for normalized images, owner-checked service functions and dashboard covers. No public bucket or new environment variables are required.

Run `npm ci` in `web` after pulling these changes, then `npm run dev`. Use `repodeck init` inside your project or resume an existing draft from the dashboard. Double-click text and edit it in the inspector. Drag a selected box or its lower-right handle. Paste an image with the canvas focused. Ctrl/Cmd+Z undoes edits and Ctrl/Cmd+Shift+Z redoes them. Wait for Saved before leaving. If another editor saved first, download the local copy before refreshing.

PNG, JPEG and WebP files may be up to 4 MiB, 12 megapixels and 6000 pixels on either axis. Uploads are re-encoded as PNG up to 1600 pixels per side and 2 MiB each. Each presentation has 24 asset slots including recent replacements. Unreferenced images older than one day are removed on the next upload. Deleting the presentation removes its assets. Drafts allow 60 slides and 400 KB of JSON. Export uses the current browser document with a 40 MB limit on encoded image occurrences. PDF uses standard fonts and rasterizes unsupported glyph lines. PowerPoint may substitute unavailable fonts and approximate corner radii. Edits and exports use no generation credits.

Python examples and coding exercises under `fixtures/` are scanner regression inputs. Production code is TypeScript. The test-only environment flag `REPODECK_SCREENSHOTS=1` retains review artifacts under `.repodeck-local/`.

See the [intelligence report contract](INTELLIGENCE.md) for ranked local findings, AI provenance, source coverage and review requirements.

## Repository layout

See the [website setup and architecture](docs/PHASE3.md) for the Next.js application in `web/` and the database migration in `supabase/`. The command-line interface in `cli/src/index.ts` calls the local scanner and report builder in `cli/src/`. The code in `cli/src/ai/` prepares evidence, checks permissions, calls approved providers and validates their answers.

- `cli/tests/` contains automated tests.
- `fixtures/` contains small sample projects for testing, including example websites and APIs.
- `sample.json` and `mock-intelligence.json` are examples used in tests.
- `cli/node_modules/` and `cli/dist/` are created locally by installation and compilation.
- Store private reports and temporary output in `.repodeck-local/` at the repository root. Create that directory before using it as an output destination.

Phase 1 is an offline TypeScript CLI. It reads local files as data, summarizes the repository in the terminal and optionally creates a validated JSON report. It never runs project code or sends files anywhere.

## Local setup

Use Node.js 22 or later and npm. From the repository root run

```sh
cd cli
npm ci
npm run build
node dist/index.js --help
node dist/index.js --version
node dist/index.js scan
node dist/index.js scan --path ../fixtures/next --output ../repodeck-demo.json
```

On Windows PowerShell use npm.cmd in place of npm if script execution is restricted. For a session-local command on Windows, run this from cli after building

```powershell
$repoDeckCli = (Resolve-Path .\dist\index.js).Path
function repodeck { node $repoDeckCli @args }
repodeck scan --path ..\fixtures\privacy
repodeck scan --path "C:\work\my project" --max-files 40 --max-file-bytes 65536 --max-bytes 524288
```

The default target is the working directory. Output paths are relative to the working directory. Choose a new filename in an existing directory. RepoDeck refuses to overwrite files. See [sample.json](sample.json) for the Next.js fixture.

## Selection and privacy

- The scanner skips symbolic links, dependency trees, caches and build directories before descending. Nested .gitignore files can override parent patterns within reachable directories. Global Git configuration and ignore rules outside the scan root are unused.
- Filename filters exclude likely secrets, keys, environment files, generated artifacts and unsupported formats. Only recognized source, documentation and configuration files up to 128 KiB are considered. Binary and invalid UTF-8 content is excluded. Common credential patterns cause the entire file to be omitted with a warning.
- README files, manifests and potential entry points come first, followed by architecture notes, schemas, core and API code, configuration, tests, other docs and source. Relative path breaks ties. Files that do not fit are skipped. Defaults are 100 selected files and 1 MiB of selected content.
- Discovery counts regular files encountered outside pruned directories. Links and pruned directories have separate counts. Metadata covers eligible files even beyond selection limits, so limits do not cap traversal, metadata or final JSON size. Sizes refer to original bytes.
- Extensions indicate languages. Node package manifests, Python requirements, simple pyproject tables and selected Python imports provide technology evidence. Node.js indicates a package ecosystem, not a verified runtime. Java and C/C++ detection is extension-based. Entry points are filename guesses. Missing metadata uses null or empty arrays.

Secret detection can miss values or exclude safe files. Review reports before sharing. File paths are relative, but source text can contain personal data or literal absolute paths. Scan a stable directory because files changing during traversal may affect results.

## Development

Run these from cli. The test command builds first and uses Node's test runner. Biome handles formatting and linting.

```sh
npm run format
npm run lint
npm run typecheck
npm test
```

## Phase 2 — Repository intelligence

The scan command stays local. The analyze command can send source to approved providers after review. Run the following commands from cli after building.

```powershell
node dist/index.js analyze --dry-run
node dist/index.js analyze --path ../fixtures/next --dry-run --inspect
node dist/index.js analyze --report ../sample.json --dry-run
node dist/index.js analyze --path ../fixtures/backend --output ../analysis.json --inspect
```

Use either a directory or a Phase 1 report. The default is the current directory. Reports are validated with the existing schema. Only supplied file contents and relative paths are used. The CLI never opens paths listed inside reports. It reapplies filename and content filters and recomputes priority, language and framework hints.

### Configure Groq locally

Read the Phase 2.5 eligibility requirements below. Live use requires GROQ_FREE_ONLY=true on an unbilled account.

1. Create a key in the [Groq console](https://console.groq.com/keys).
2. From cli, run `if (!(Test-Path ..\.env)) { Copy-Item ..\.env.example ..\.env }`. Edit the existing RepoDeck root .env privately. Set GROQ_API_KEY to your key and GROQ_MODEL to openai/gpt-oss-20b. Alternatives include openai/gpt-oss-120b and opt-in preview qwen/qwen3.8-27b.
3. Environment variables override that fixed development file. RepoDeck never searches the working directory for configuration. Keep credentials out of commands, reports and version control. No key is needed for scanning or dry runs.
4. Run `npm.cmd run test:live` only for an intentional live test. This builds the CLI, previews the synthetic Next fixture and asks permission. Do not approve with a billing-enabled account. Success creates ../repodeck-live-repeat.json. The earlier verified synthetic run is in ../repodeck-live.json. Strict mode can still return provider-side generation errors. RepoDeck attempts one correction within budget and rejects invalid output. Inspect evidence and usage in that file. Choose a new output path with the CLI to repeat.

### Review and transfer

The preview lists the destination, request estimates and source ranges. Use --inspect on the actual invocation to see exactly which source messages and structured output schema are prepared. Terminal scrollback can retain source. Only y or yes approves transfer, including retries, correction requests and synthesis of derived summaries. Any other response declines. Dry runs never send or save. The client uses Node fetch with a fixed HTTPS endpoint, disabled redirects, no tools and one retry policy. No automatic prompt or provider response logs are created. Use --output for an exclusive local JSON file.

Treat all output as sensitive. Filters can miss credentials, personal data and prompt injections. Review before approval. Only send repositories you are authorized to share with every selected provider. The model can make mistakes even with valid citations.

### Context and budgets

| Flag | Default | Scope |
| --- | ---: | --- |
| --max-input | 4500 | Estimated tokens per request |
| --max-output | 3200 | Completion cap including reasoning, module calls capped at 1200 |
| --max-batches | 4 | Source batches before synthesis |
| --max-requests | 8 | All attempts including synthesis and retries |
| --max-total | 30000 | Cumulative budgeted input across attempts |
| --token-margin | 30 | Additional input headroom in percent |

The [Groq model catalog](https://console.groq.com/docs/models) lists 131,072 context tokens and 65,536 maximum completion tokens for the two GPT-OSS models. Both support [strict structured outputs](https://console.groq.com/docs/structured-outputs). Check [rate limits](https://console.groq.com/docs/rate-limits) for your account. Default settings aim to fit an individual request under 8,000 tokens. Several sequential calls can still trigger throttling. Harmony tokenization covers serialized messages, instructions and schema with 8% formatting overhead plus 96 framing tokens. A configurable 30% safety margin applies on top of that baseline, since the earlier 1,678-token estimate measured 2,044 tokens at Groq (about 22% higher). Planning sizes both request modes and reserves completion capacity including reasoning separately. Each attempt debits the greater of its estimate and reported input, including responses rejected locally. Missing usage keeps the estimate. Provider formatting can change the actual count.

- Exact duplicate contents are dropped. Priority comes first and paths group related files within a priority. A small project requests an overview and findings. Larger inputs use binary search for whole-line chunks. A large file rotates behind other files after filling a batch. Overlong individual lines can be omitted.
- Sequential modules return cited findings. Synthesis takes findings in rounds across modules and reserves a full input request. All successful module summaries remain in the saved report even when some findings do not fit synthesis. A single available request uses a prioritized direct subset.
- Requests time out after 60 seconds. Transient failures get up to two backoff retries with jitter. Retry-After is respected and waits over two minutes end that route. Strict json_schema comes first. Recognized generation failures, invalid JSON or invalid evidence can trigger one json_object attempt per stage with the same evidence and explicit schema instructions. Both modes pass the same local validation. Inspect previews both source request variants. Credentials, unrelated permanent failures and throttling never trigger mode changes. All attempts share the same budgets. Permanent errors stop that route. Failed batches are counted. The CLI can return a partial or basic report when AI is unavailable.
- Coverage describes Phase 1 selected files only. Files analyzed include partial files. Sensitive omissions are counted without listing their paths. Full coverage means the selected ranges reached successful requests, without guaranteeing every topic was understood. Direct analysis uses zero intermediate batches. Duration measures the AI stage after approval. Usage totals include only provider-reported counts and remain null when unavailable.
- Claims distinguish implemented, installed, planned, documented and inferred findings. Nulls and empty lists signal missing information. Validation checks inclusive line ranges, synthesis references and component IDs. Metric quotes must include a number and match cited text. These checks cannot prove semantic accuracy or independently verify benchmarks. Schema 1.0 now treats presentationOutline as optional. New requests omit it. Older outlines still validate under the original constraints. Consumers must tolerate an absent outline. Unknown architecture uses a null description and empty collections. Optional analysisMetadata.responseModes records attempted modes in order and budgetedInputTokens records the usage-adjusted debit.

### Offline verification

`npm.cmd test` builds and runs scanner tests and simulated AI responses without network calls or credits. [mock-intelligence.json](mock-intelligence.json) shows a synthetic result using [sample.json](sample.json). Its request count and timings describe a mock run. No live result is implied.

## Phase 2.6 reliability

From cli after building, run `node dist/index.js analyze --basic --path ../fixtures/heldout/library` for a local report. No transfer or credentials are needed. The CLI also falls back locally after route exhaustion. Check analysisMetadata.mode before counting AI success. Only ai indicates complete AI generation. Retry without --basic and choose a new output path for enhancement. For optional Python AST parsing, set REPODECK_PYTHON to the absolute path of a trusted Python 3.9+ interpreter. See [provider eligibility](PROVIDERS.md) for model limits.

## Provider selection

Read [provider terms and quota review](PROVIDERS.md) before enabling any transfer. No API credentials are needed for tests, scanning or dry runs. From cli, copy ../.env.example to ../.env only if the latter does not already exist. Keep keys local and out of the scanned project. Environment variables override RepoDeck's own root file.

| Setting | Meaning |
| --- | --- |
| GROQ_API_KEY | Local Groq key |
| GROQ_MODEL | openai/gpt-oss-20b by default, openai/gpt-oss-120b or qwen/qwen3.8-27b |
| GROQ_FREE_ONLY | Set true only after verifying an unbilled Groq Free organization |
| GEMINI_API_KEY | Optional key for an isolated unbilled Google project |
| GEMINI_FREE_ONLY | Set true only after checking Free tier without linked billing |
| GEMINI_ELIGIBLE | Set true only for eligible business use, adult users, allowed locations and data terms |

No live calls are enabled by the example file. The flags are operator attestations. Paid account status cannot be inferred from a key. Check the live plan before each session. Additional providers require explicit selection. The default is groq alone. groq-alt selects 120B when the configured model is 20B and selects 20B otherwise. qwen explicitly selects the preview model. Gemini uses gemini-3.1-flash-lite and requires --public-source. By default treat source as confidential. Never classify private, sensitive or personal material as public. A conservative extra filter blocks likely emails and confidentiality markers. Filters cannot replace classification or permission.

```powershell
node dist/index.js analyze --path ../fixtures/benchmark/web --dry-run
node dist/index.js analyze --path ../fixtures/benchmark/api --providers groq,groq-alt --dry-run
node dist/index.js analyze --path ../fixtures/benchmark/ml --providers groq,gemini --public-source --inspect --dry-run
```

The preview lists the selected routes, including potential fallbacks. Dry runs show planned routes even without keys. Live selection skips missing or unconfirmed credentials. The single confirmation applies only to the displayed destinations, source ranges, retries and derived findings. Changing destinations requires another invocation and consent. No parallel model voting. No OpenRouter or Cloudflare transfer.

### Execution and accuracy

The CLI owns configuration, review, consent and local output. Trusted code can instantiate AnalysisService and call run(userScope, preparedPlan, approvedConfigs, {signal, progress}). Make the scope an authenticated server-side user identifier. Obtain consent for every member of approvedConfigs. Keep keys server-side in any future deployment. Use prepare with all credential values for filtering, the limits below and a 55% minimum input margin when Gemini is eligible. The shared 131,072 context ceiling is conservative for Gemini. Harmony is an estimate for Gemini. Gemini uses native JSON schema followed by JSON MIME if needed. Groq uses strict JSON Schema followed by JSON object mode. Schema fields unsupported by the Gemini adapter retain local Zod checks.

When both GPT-OSS models are approved, the router prefers 20B for direct analysis and 120B for modules and synthesis. Optional per-stage scores supplied to the service constructor can reorder eligible models after review of measured benchmark results. Each model gets at most one JSON correction per stage. Transient failures on a single route allow two jittered retries. With alternatives, prefer the next eligible route. A quota error blocks the provider across models. Other permanent model failures block the model or provider as appropriate. A circuit opens after exhausted transport retries, quota failures or permanent errors. Retry-After and supported reset hints can extend cooldown. Safety blocks stop processing. All routes consume the same analysis budget. If synthesis cannot be validated, usable module claims remain in a partial report. The optional attempts metadata records per-attempt mode, provider, model, timing, usage, acceptance and failure category in completed reports.

Local detectedFacts contain source-linked language and framework indicators, roles, manifest dependencies, package names, route and schema matches, selected behavior and named evaluation results. Simple Express routes, Python app decorators, SQL tables, Prisma models and Python ORM classes are recognized. Manifest-only implementation claims are downgraded. Local matches can supplement sparse output as inferences. Module findings missing from synthesis are retained with citations. Explicit metric labels and source quotes are required. Missing code paths, comments, aliases, split manifests, dynamically registered routes and natural-language ambiguity limit accuracy. Full file coverage is not a quality guarantee.

AnalysisService defaults per process are 10 analyses and 5 future presentation reservations per user per UTC day, 2 concurrent jobs, 50 requests and 100,000 reserved tokens per provider per UTC day, 1 MiB selected source, 60-second request timeout and 60-second circuit cooldown. Constructor overrides are available. Provider token reservations include the completion cap. The service holds the latest full validated result for five minutes for matching user, source, settings, prompt/schema version and route identity. This uses a SHA-256 fingerprint of sorted relative paths and normalized source hashes. A cache hit returns original run metadata and reports reuse via progress. Separate CLI processes do not share memory. There is no disk cache or cross-user reuse. Future persistence must use a user-scoped key, access controls, atomic reservations and durable expiry. In-memory limits are neither distributed nor a billing guarantee.

### Synthetic comparison pending approval

Compare each of groq (20B), groq-alt (120B) and gemini separately on the same four fixtures. Pin GROQ_MODEL to the default for this comparison. Run sequentially and stop if a provider has inadequate free capacity. Do not route between providers in a benchmark cell. Each cell allows two attempts total, 3,400 estimated input tokens per attempt, 6,800 total and 2,500 completion tokens per attempt. All 12 cells combined allow at most 24 requests, 81,600 estimated input tokens and 60,000 completion tokens. Offline initial estimates total 29,015 before retries. Recheck estimates before approval.

```powershell
foreach ($model in 'groq','groq-alt','gemini') {
  foreach ($case in 'web','api','ml','orders') {
    node dist/index.js analyze --path "../fixtures/benchmark/$case" --providers $model --public-source --max-input 3400 --max-output 2500 --max-requests 2 --max-total 6800 --dry-run
  }
}
```

These commands only preview. After separate budget authorization, run each approved case once with --inspect and a unique --output path instead of --dry-run. Record failures, including invalid reports and quota errors. Do not repeat failed cells beyond the cap. Run the local scorer on each saved report from cli, for example `node tests/score.cjs api ../repodeck-api.json`. Review the expected facts it lists. Web should filter local issues, API should validate quantity and query SQLite, ML should split Iris and evaluate a pipeline without claiming an observed score, and orders should aggregate stock, apply discounts and reuse receipts. No external database service, authentication, payment processor or measured performance is evidenced.

Count each distinct factual claim once against the fixture and its cited lines. Unsupported and contradictory claims both count as unsupported. Count the expected behaviors correctly described. Supply the three counts after the report path in order of supported claims, unsupported claims and covered behaviors. Score accuracy as supported / all claims and coverage as covered / expected. Report no accuracy when there are no claims. The scorer independently checks the fixture fingerprint, schema and citation ranges. Compare request acceptance, successful runs / planned cases, latency and token use, including failures separately when no report exists. Unknown provider usage stays unknown. Do not treat this small sample as production reliability evidence.

### Future presentation contract

After repository connection the playground will collect an editable title suggested from project metadata, optional subtitle, slide count (10), font (Inter), theme (professional dark), language (English), purpose (technical overview), aspect ratio (16:9) and preferred export (PPTX or PDF). A later AI step will generate structured slide content from approved intelligence and content settings. The editor and export engines will render it. Font, theme, aspect ratio and layout changes reuse content without AI regeneration. This phase implements no presentation generation, UI, export or database.
