import Link from "next/link";
import { ArrowRight, CirclePlay, Terminal } from "lucide-react";
import { Navigation } from "@/components/landing/Navigation";
import DeckDemo from "@/components/landing/DeckDemo";
import {
  FAQ,
  Features,
  Footer,
  Pricing,
  UseCases,
  Workflow,
} from "@/components/landing/Sections";

export default function Home() {
  return (
    <div className="rd-public">
      <Navigation />
      <main id="main">
        <section className="rd-hero">
          <div className="rd-wrap rd-hero-grid">
            <div className="rd-intro">
              <div className="rd-badge">
                <Terminal size={15} aria-hidden /> Developer preview
              </div>
              <h1>
                You build the code.
                <br />
                <span>We build the deck.</span>
              </h1>
              <p>
                Connect your repository from the terminal, review the evidence
                and generate a technical presentation.
              </p>
              <div className="rd-actions">
                <Link className="rd-btn rd-primary" href="/login">
                  Get started free <ArrowRight size={18} aria-hidden />
                </Link>
                <a className="rd-btn rd-secondary" href="#how-it-works">
                  <CirclePlay aria-hidden size={18} />
                  See how it works
                </a>
              </div>
              <small>Three free credits. One per generated deck.</small>
            </div>
            <DeckDemo />
          </div>
        </section>
        <Workflow />
        <Features />
        <UseCases />
        <div className="rd-band">
          <Pricing />
        </div>
        <FAQ />
      </main>
      <Footer />
    </div>
  );
}
