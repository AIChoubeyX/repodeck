# Provider eligibility and routing

Review date 18 December 2026. These are published allowances and constraints, not guarantees of capacity or approval for a particular deployment. No inference calls or billing changes were made for this review. Check the account dashboard and terms again before activation.

## Free access comparison

| Candidate | Published free limits | Context / maximum output in tokens | API and output | Decision |
| --- | --- | --- | --- | --- |
| [Groq GPT-OSS 20B](https://console.groq.com/docs/models) | 10 RPM, 100 RPD, 8K TPM, 200K TPD | 131,072 / 65,536 | OpenAI-compatible chat, strict JSON Schema and JSON object | Primary, openai/gpt-oss-20b |
| [Groq GPT-OSS 120B](https://console.groq.com/docs/models) | Same published row | 131,072 / 65,536 | Same | Optional, openai/gpt-oss-120b |
| [Gemini 3.1 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite) | Free text input and output. Project-specific RPM, TPM and RPD | 1,048,576 / 65,536 | Native generateContent, JSON schema subset or JSON MIME | Opt-in, gemini-3.1-flash-lite |
| [Gemini 3.6 Flash](https://aistudio.google.com/docs/models/gemini-3.6-flash) and [3.8 Flash](https://aistudio.google.com/docs/models/gemini-3.8-flash) | Model cards list free text input and output. Check active limits | 1,048,576 / 65,536 each | Gemini API, structured output | Research only |
| [OpenRouter openai/gpt-oss-120b:free](https://openrouter.ai/openai/gpt-oss-120b:free) | 20 RPM, 50 RPD on zero purchases. No fixed token quota confirmed | 131,072 / endpoint-specific, unverified | OpenAI-compatible. Schema support varies by endpoint | Disabled |
| [Cloudflare @cf/openai/gpt-oss-20b](https://developers.cloudflare.com/workers-ai/models/gpt-oss-20b/) | 10,000 Neurons/day across Workers AI, default text limit 300 RPM. Token equivalent depends on input/output mix | 128,000 / separate completion cap unconfirmed | Workers binding and REST. Model absent from JSON mode support list | Future only |

RPM and RPD count requests per minute and per day. TPM and TPD count tokens. Do not add model quotas together to estimate a guaranteed pool.

### Groq

Use an organization on Free with no chargeable plan. [Billing FAQ](https://console.groq.com/docs/billing-faqs) specifies payment information for upgrade. [Free limits](https://console.groq.com/docs/rate-limits) apply at organization level and the dashboard takes priority. Both models support [strict mode](https://console.groq.com/docs/structured-outputs). [Services agreement](https://console.groq.com/docs/legal/services-agreement) permits application integration subject to end-user obligations, model terms and export controls. No resale of the account. Check sanctions, destination law and customer authorization before public use.

The services agreement limits use of customer training data to service provision. [Data controls](https://console.groq.com/docs/your-data) describe no default inference storage, possible reliability and abuse logs for up to 30 days, legal exceptions, US storage and optional zero retention. For private projects verify rights and required controls, including ZDR where needed, before approving. Confidential classification does not authorize sending secrets.

### Google

Use a separate Free project without linked billing. [Billing](https://aistudio.google.com/docs/billing) and [rate limits](https://aistudio.google.com/docs/rate-limits) direct developers to [active project limits](https://aistudio.google.com/rate-limit). No universal numeric free quota is assumed. Never enable prepaid, postpaid or paid tools. The adapter uses [native structured output](https://aistudio.google.com/docs/structured-output?generate-content=true) and local validation. Check model availability and quota in the actual project before use.

[Additional terms](https://ai.google.dev/gemini-api/terms) restrict clients to professional or business purposes and adult audiences. Use only in [available regions](https://ai.google.dev/gemini-api/docs/available-regions). Clients available to users in the EEA, Switzerland or UK require paid service there. Do not enable this free route for those users or an unrestricted global audience. Unpaid submissions can be reviewed by humans and used for product improvement including training. Exclude personal, confidential and sensitive data. [Abuse monitoring](https://aistudio.google.com/docs/usage-policies) describes 55-day retention for abuse detection. This is not a promise that all other uses expire then.

### OpenRouter

The [free plan](https://openrouter.ai/pricing) and [free variant limits](https://openrouter.ai/docs/api/reference/limits) require no credit purchase for the base allowance. No payment upgrade or pooled key workaround. The model page lists the free ID but excludes EU in-region routing. Endpoint availability, output limit and [structured output support](https://openrouter.ai/docs/guides/features/structured-outputs) must be pinned and rechecked. [Terms](https://openrouter.ai/terms) require adult eligibility, lawful use and reviewing model terms for the intended public application. No global geography or commercial clearance is assumed.

[OpenRouter logging](https://openrouter.ai/docs/guides/privacy/data-collection) has opt-in and safety/legal exceptions. [Upstream providers](https://openrouter.ai/docs/guides/privacy/provider-logging) can differ on training and retention. A free suffix cannot guarantee private processing. No live adapter or key loading until an eligible endpoint, license, zero-cost routing and acceptable data policy are verified.

### Cloudflare

[Free service](https://developers.cloudflare.com/workers-ai/platform/pricing/) stops above the allocation unless upgraded. Stay on Workers Free. No paid subscription is needed. Card requirements for individual account verification were not independently established. See [rate limits](https://developers.cloudflare.com/workers-ai/platform/limits/) and [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/). The [data policy](https://developers.cloudflare.com/workers-ai/platform/data-usage/) rules out training and describes zero retention for stateless inference with exceptions for selected stateful features. Check [self-serve terms](https://www.cloudflare.com/terms/), model rights and export/sanction restrictions before commercial deployment. No universal user-region list or residency guarantee assumed.

## Release boundary

The same IDs can also be billable. Keys do not attest to plan status. RepoDeck requires explicit free-account attestations and approval, and has no billing or upgrade calls. A false or stale attestation can still result in charges. Use isolated unbilled accounts, disable paid upgrades and recheck account status. If uncertain, keep the flags false and use offline mode. Never use multiple accounts, key rotation or provider switching to evade limits. Do not enable a public endpoint until per-user eligibility, authorization, durable quota enforcement and spend controls exist.
