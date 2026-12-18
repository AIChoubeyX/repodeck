# RepoDeck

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

The scan command stays local. The analyze command can send source to Groq after review. Run the following commands from cli after building.

```powershell
node dist/index.js analyze --dry-run
node dist/index.js analyze --path ../fixtures/next --dry-run --inspect
node dist/index.js analyze --report ../sample.json --dry-run
node dist/index.js analyze --path ../fixtures/backend --output ../analysis.json --inspect
```

Use either a directory or a Phase 1 report. The default is the current directory. Reports are validated with the existing schema. Only supplied file contents and relative paths are used. The CLI never opens paths listed inside reports. It reapplies filename and content filters and recomputes priority, language and framework hints.

### Configure Groq locally

1. Create a key in the [Groq console](https://console.groq.com/keys).
2. From cli, run `if (!(Test-Path ..\.env)) { Copy-Item ..\.env.example ..\.env }`. Edit the existing RepoDeck root .env privately. Set GROQ_API_KEY to your key and GROQ_MODEL to openai/gpt-oss-20b. The other supported choice is openai/gpt-oss-120b.
3. Environment variables override that fixed development file. RepoDeck never searches the working directory for configuration. Keep credentials out of commands, reports and version control. No key is needed for scanning or dry runs.
4. Run `npm.cmd run test:live` only for an intentional live test. This builds the CLI, previews the synthetic Next fixture and asks permission. Approving can incur charges. Success creates ../repodeck-live.json. Inspect evidence and usage in that file. Choose a new output path with the CLI to repeat.

### Review and transfer

The preview lists the destination, request estimates and source ranges. Use --inspect on the actual invocation to see exactly which source messages and structured output schema are prepared. Terminal scrollback can retain source. Only y or yes approves transfer, including retries, correction requests and synthesis of derived summaries. Any other response declines. Dry runs never send or save. The client uses Node fetch with a fixed HTTPS endpoint, disabled redirects, no tools and one retry policy. No automatic prompt or provider response logs are created. Use --output for an exclusive local JSON file.

Treat all output as sensitive. Filters can miss credentials, personal data and prompt injections. Review before approval. Only send repositories you are authorized to share with Groq. The model can make mistakes even with valid citations.

### Context and budgets

| Flag | Default | Scope |
| --- | ---: | --- |
| --max-input | 4500 | Estimated tokens per request |
| --max-output | 3200 | Completion cap including reasoning, module calls capped at 1200 |
| --max-batches | 4 | Source batches before synthesis |
| --max-requests | 8 | All attempts including synthesis and retries |
| --max-total | 30000 | Estimated cumulative input across attempts |

The [Groq model catalog](https://console.groq.com/docs/models) lists 131,072 context tokens and 65,536 maximum completion tokens for both supported models. Both support [strict structured outputs](https://console.groq.com/docs/structured-outputs). Check [rate limits](https://console.groq.com/docs/rate-limits) for your account. Default settings aim to fit an individual request under 8,000 tokens. Several sequential calls can still trigger throttling. Harmony tokenization covers serialized messages, instructions and schema with an 8% margin plus 96 tokens. Provider formatting can change the actual count.

- Exact duplicate contents are dropped. Priority comes first and paths group related files within a priority. A small project goes directly to the project schema. Larger inputs use binary search for whole-line chunks. A large file rotates behind other files after filling a batch. Overlong individual lines can be omitted.
- Sequential modules return cited findings. Synthesis takes findings in rounds across modules and reserves a full input request. All successful module summaries remain in the saved report even when some findings do not fit synthesis. A single available request uses a prioritized direct subset.
- Requests time out after 60 seconds. Transient failures get up to two backoff retries with jitter. Retry-After is respected and waits over two minutes stop the run. Invalid output gets one regeneration attempt per stage call. All attempts share the same budgets. Configuration and authentication failures stop immediately. Failed batches are counted. No successful batch or failed final synthesis means no report.
- Coverage describes Phase 1 selected files only. Files analyzed include partial files. Sensitive omissions are counted without listing their paths. Full coverage means the selected ranges reached successful requests, without guaranteeing every topic was understood. Direct analysis uses zero intermediate batches. Duration measures the AI stage after approval. Usage totals include only provider-reported counts and remain null when unavailable.
- Claims distinguish implemented, installed, planned, documented and inferred findings. Nulls and empty lists signal missing information. Validation checks inclusive line ranges, synthesis references and component IDs. Metric quotes must include a number and match cited text. These checks cannot prove semantic accuracy or independently verify benchmarks. The slide outline is a suggestion.

### Offline verification

`npm.cmd test` builds and runs scanner tests and simulated AI responses without network calls or credits. [mock-intelligence.json](mock-intelligence.json) shows a synthetic result using [sample.json](sample.json). Its request count and timings describe a mock run. No live result is implied.
