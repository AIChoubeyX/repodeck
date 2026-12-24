import Link from "next/link";
import {
  ArrowRight,
  Check,
  Plus,
  Layers3,
  Terminal,
  FileCode2,
  LockKeyhole,
  Braces,
  GitPullRequest,
  GraduationCap,
} from "lucide-react";
import Brand from "../shared/Brand";

const steps = [
  {
    icon: Terminal,
    title: "Scan in your terminal",
    body: "Run the local scanner inside your project. RepoDeck identifies entry points, frameworks and implementation details.",
  },
  {
    icon: FileCode2,
    title: "Review the evidence",
    body: "Inspect findings alongside their source references. Review the proposed transfer in your terminal before sharing it.",
  },
  {
    icon: Layers3,
    title: "Shape your presentation",
    body: "Choose your purpose, slide count and design. Generate a draft and review each slide alongside its evidence.",
  },
];

export function Workflow() {
  return (
    <section className="rd-wrap rd-section" id="how-it-works">
      <p className="rd-label">How it works</p>
      <h2>From repo to review.</h2>
      <ol className="rd-steps">
        {steps.map(({ icon: Icon, title, body }, index) => (
          <li key={title}>
            <div>
              <Icon size={25} aria-hidden />0{index + 1}
            </div>
            <h3>{title}</h3>
            <p>{body}</p>
          </li>
        ))}
      </ol>
      <div className="rd-caption">
        <Terminal size={17} aria-hidden />{" "}
        <span>
          Run <code>repodeck init</code> in your repository to connect your
          terminal to RepoDeck.
        </span>
      </div>
    </section>
  );
}

export function Features() {
  return (
    <section id="features" className="rd-band">
      <div className="rd-wrap rd-section rd-split">
        <div>
          <p className="rd-label">Features</p>
          <h2>
            Keep your code
            <br />
            in context.
          </h2>
          <p className="rd-copy">
            A local scan gives you a starting point even when AI is unavailable.
            Every explanation is yours to check.
          </p>
        </div>
        <div className="rd-feature-list">
          <article>
            <Braces aria-hidden />
            <div>
              <h3>Source-linked findings</h3>
              <p>
                Trace routes, data models and validation logic back to the files
                and lines that support them.
              </p>
            </div>
          </article>
          <article>
            <LockKeyhole aria-hidden />
            <div>
              <h3>Local by default</h3>
              <p>
                Run a basic analysis without sending code to an AI provider. The
                CLI asks for approval before any AI transfer.
              </p>
            </div>
          </article>
          <article>
            <Layers3 aria-hidden />
            <div>
              <h3>A configurable canvas</h3>
              <p>
                Set the title, font, template and aspect ratio for your project.
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

export function UseCases() {
  return (
    <section className="rd-wrap rd-section">
      <p className="rd-label">Use cases</p>
      <h2>What will you present?</h2>
      <div className="rd-uses">
        <div>
          <GitPullRequest aria-hidden />
          <h3>Architecture reviews</h3>
          <p>Walk a team through a request path and the decisions behind it.</p>
        </div>
        <div>
          <GraduationCap aria-hidden />
          <h3>Project defenses</h3>
          <p>Connect your implementation to the ideas you explored in class.</p>
        </div>
        <div>
          <Braces aria-hidden />
          <h3>Developer handoffs</h3>
          <p>
            Show a new contributor where to start and which modules work
            together.
          </p>
        </div>
      </div>
    </section>
  );
}

export function Pricing({ standalone = false }: { standalone?: boolean }) {
  const Heading = standalone ? "h1" : "h2";
  return (
    <section id="pricing" className="rd-wrap rd-section rd-pricing">
      <p className="rd-label">Pricing</p>
      <Heading>Start with three credits.</Heading>
      <p className="rd-copy">
        Each successful deck uses one credit. Scanning, saving settings and
        viewing drafts are free.
      </p>
      <div className="rd-plans">
        <article>
          <h3>Free</h3>
          <strong>₹0</strong>
          <p>Three credits on account setup</p>
          <ul>
            {[
              "Connected project playground",
              "Three standard templates",
              "Saved drafts and slide previews",
            ].map((t) => (
              <li key={t}>
                <Check size={16} aria-hidden />
                {t}
              </li>
            ))}
          </ul>
          <Link className="rd-btn rd-primary" href="/login">
            Get started free <ArrowRight aria-hidden size={17} />
          </Link>
        </article>
        <article>
          <h3>
            Credit pack <span>Proposed</span>
          </h3>
          <strong>
            ₹49 <small>for 10 credits</small>
          </strong>
          <p>Ten additional presentation credits</p>
          <ul>
            {[
              "Selected premium themes",
              "Selected premium features",
              "Billing terms to be confirmed",
            ].map((t) => (
              <li key={t}>
                <Check size={16} aria-hidden />
                {t}
              </li>
            ))}
          </ul>
          <button className="rd-btn" disabled>
            Purchases unavailable
          </button>
        </article>
      </div>
      <p className="rd-footnote">
        Edit saved drafts and download PDF or PowerPoint files. Premium pricing,
        features and access duration may change.
      </p>
    </section>
  );
}

export function FAQ() {
  return (
    <section id="faq" className="rd-wrap rd-section rd-split">
      <div>
        <p className="rd-label">FAQ</p>
        <h2>Good to know.</h2>
      </div>
      <div className="rd-questions">
        {[
          [
            "What can I use today?",
            "Connect your repository, review local findings and generate a saved slide deck. Edit the slides, then download a PDF or editable PowerPoint file.",
          ],
          [
            "Does the website upload my repository?",
            "No. The CLI asks you to approve a summary of findings and evidence references before it sends them to your workspace.",
          ],
          [
            "Do I need an AI key?",
            "No key is needed to generate a deterministic deck. Where available, optional AI generation requires approval to share project metadata with Groq.",
          ],
          [
            "How do credits work?",
            "Connecting, scanning and configuring are free. Each successfully generated deck uses one credit. Viewing drafts is free. Deleting a deck does not restore a credit.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus size={19} aria-hidden />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="rd-footer">
      <div className="rd-wrap">
        <Brand />
        <nav aria-label="Footer">
          <Link href="/#how-it-works">How it works</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/#faq">FAQ</Link>
          <Link href="/login">Sign in</Link>
        </nav>
        <small>© {new Date().getFullYear()} RepoDeck</small>
      </div>
    </footer>
  );
}
