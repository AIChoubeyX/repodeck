# Reviewing repository presentations

Run `repodeck init` from the application root. The CLI shows the complete proposed payload including short documentation excerpts. Check the recipient, paths and excerpts before typing SEND. Cancel if any part is private. A connection can be reviewed even if generation is blocked. Empty and generated-only projects stop locally. For an ambiguous project, inspect the selected paths and reconnect from the relevant application folder. A description can clarify the intent, but cannot authorize unsupported claims.

## Evidence and narrative

The shared intelligence contract is version 1. Identity and coverage accompany eligibility, a category estimate, confidence, findings with file and line references, purpose evidence, documented claims and their status, features, methods, stack roles, tests, modules, local imports, limitations and proposals. Notebook references count lines of extracted code across code cells. Module-level import evidence is labeled separately. A static match is an implementation signal. Only execution could confirm the behavior. Partial coverage can hide important functionality.

The service derives the plan from the owner's stored project. It never accepts a submitted eligibility flag. It requires explicit mode selection and consent. Review and settings are free. A temporary credit reservation is released on failure. The existing database transaction saves a valid presentation and debits once. Editing a draft uses the separate revision-checked slide edit migration and never updates the ledger.

Five slides cover the title, objectives, components, methods and a conclusion with limits. Eight separates features, technology roles and trade-offs. Ten adds implementation detail and proposals. Longer decks require additional distinct evidence. Select fewer slides if the plan cannot be supported. A directed diagram means a local import. An inventory makes no claim about communication order. A workflow is a presentation sequence, not a runtime trace.

AI receives compact approved section material and reference IDs. Owner context is excluded. A single bounded request can edit headings, presenter cues and surface wording. Body changes must preserve the ordered terms. Rejection ends that attempt. A deterministic deck requires a separate explicit choice.

## Acceptance rubric

Review each rendered deck against the project, in presentation order, at the intended viewing size. Record individual scores and one reason for each deduction. Any serious unsupported claim, invalid relationship, exposed private material or unresolved citation blocks acceptance regardless of score. Require 80 or more on **each** project, including a held-out example.

| Area | Points | Full credit requires |
| --- | ---: | --- |
| Accuracy and grounding | 30 | 15 for supported statements, 10 for correct component relationships, 5 for traceable evidence |
| Understanding | 25 | 10 for a clear purpose, 10 for specific behavior, 5 for separating evidence from uncertainty |
| Narrative | 20 | 10 for complete appropriate sections, 5 for logical transitions, 5 for a useful conclusion |
| Composition | 15 | 5 each for hierarchy, balanced grouping and legible diagrams |
| Readability | 10 | 5 for natural concise wording, 5 for absence of repetition |

The automated gate checks schema and geometry, evidence IDs, section order, constrained edits, repeated content, placeholder language, diagram connectors and estimated text fit. Human review must check meaning, privacy, the scope of claims, transitions, typography and visual balance. A passing test or successful render cannot establish those judgments.

## Offline evaluation

Use the projects in `fixtures/quality` for generation. The original minimal Next.js fixture remains a connection test. The browser suite exercises three free themes at two aspect ratios. Keep screenshots, reports and diagnostics under the ignored local workspace. Use only disposable synthetic data for SQL tests. Apply `supabase/migrations/202612220001_slide_edits.sql` after the existing generation migration before using slide edits on a hosted database.