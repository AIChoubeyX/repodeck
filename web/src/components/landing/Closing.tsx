"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import s from "./Closing.module.css";

function Start() {
  return (
    <Link className={s.start} href="/dashboard">
      <ArrowUpRight aria-hidden />
      <span>Get started for free</span>
    </Link>
  );
}

export function Pricing({ standalone = false }: { standalone?: boolean }) {
  const [premium, select] = useState(false);
  const Title = standalone ? "h1" : "h2";
  return (
    <section id="pricing" className={s.pricing}>
      <Title className={s.title}>
        Start free.
        <br />
        Three decks included.
      </Title>
      <button
        className={s.toggle}
        role="switch"
        aria-checked={premium}
        aria-label="Preview planned premium pack"
        onClick={() => select(!premium)}
      >
        Free <span /> Premium <em>₹49 planned</em>
      </button>
      <div className={s.plan} aria-live="polite">
        <div key={String(premium)}>
          <strong>
            {premium ? "Premium credit pack · Planned" : "Free plan"}
          </strong>
          <div>
            <b>{premium ? "₹49" : "₹0"}</b> / {premium ? "10 more" : "3"} decks
          </div>
        </div>
        <div>
          <strong>What’s included</strong>
          <ul>
            <li>
              {premium
                ? "10 additional presentation credits"
                : "3 presentation credits"}
            </li>
            <li>
              {premium
                ? "Premium designs (access terms pending)"
                : "Standard design templates"}
            </li>
            <li>Interactive slide editing</li>
            <li>Draft management</li>
            <li>PDF and editable PowerPoint export</li>
          </ul>
        </div>
      </div>
      {premium ? (
        <button disabled className={s.bar}>
          Purchases unavailable
        </button>
      ) : (
        <Link href="/dashboard" className={s.bar}>
          Get started for free <ArrowUpRight size={18} />
        </Link>
      )}
    </section>
  );
}

const milestones = [
  ["Complete", "Repository scanning and CLI connection", "Google sign-in"],
  [
    "Complete",
    "Presentation editor",
    "Draft management",
    "PDF and PPTX export",
  ],
  [
    "Planned",
    "Product design refinements",
    "AI presentation quality improvements",
  ],
  ["Planned", "Credit purchases", "Public CLI distribution", "Public release"],
];

function Roadmap() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(
      "(prefers-reduced-motion: no-preference) and (min-height:561px)",
      () => {
        const wheel = ref.current!.querySelector("ol");
        const timeline = gsap.timeline({
          scrollTrigger: {
            trigger: ref.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.45,
          },
        });
        for (let i = 1; i < milestones.length; i++)
          timeline.to(
            wheel,
            { rotation: -40 * i, ease: "power2.inOut", duration: 1 },
            "+=0.22",
          );
        timeline.to(wheel, { duration: 0.22, rotation: -120 });
        gsap.to(
          ref.current!.querySelectorAll(":scope > div > em, :scope > div > h2"),
          {
            opacity: 0,
            scrollTrigger: {
              trigger: ref.current,
              start: "bottom bottom",
              end: "bottom 92%",
              scrub: true,
            },
          },
        );
      },
    );
    return () => media.revert();
  }, []);
  return (
    <section ref={ref} id="roadmap" className={s.roadmap}>
      <div>
        <em>The roadmap</em>
        <h2 className={s.title}>
          What’s ready today
          <br />
          and what’s next.
        </h2>
        <ol>
          {milestones.map(([status, ...items], i) => (
            <li key={items[0]} style={{ rotate: i * 40 + "deg" }}>
              <div aria-hidden>0{i + 1}</div>
              <em>{status}</em>
              <ul>
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const colors = ["#f5be75", "#9fc5d8", "#abc3ae", "#fc8d64", "#c4f044"];
function FinalCTA() {
  return (
    <section className={s.cta}>
      <div>
        <h2>Your next presentation starts in your terminal.</h2>
        <Start />
      </div>
      <div>
        <div className={s.count}>
          <b>03</b>
          <div>
            free decks<em>to get you started</em>
          </div>
        </div>
        <div aria-hidden className={s.clock}>
          {Array.from({ length: 144 }, (_, i) => {
            const x = ((i * 37) % 99) - 49;
            const depth = Math.sqrt(2500 - x * x);
            return (
              <i
                key={i}
                style={{
                  left: 48 + x + "%",
                  top: 48 + (depth * ((i * 29) % 103)) / 110 + "%",
                  background: colors[i % 5],
                  rotate: i * 53 + "deg",
                  animationDelay: -(i % 19) / 7 + "s",
                }}
              />
            );
          })}
          <span />
          <span />
          <span />
        </div>
      </div>
    </section>
  );
}

const questions = [
  [
    "What is RepoDeck?",
    "RepoDeck turns findings from your software project into a presentation you can edit, save and export.",
  ],
  [
    "How do I connect my repository?",
    "With the RepoDeck CLI installed, run repodeck init in your project folder. Follow the link to sign in with Google, confirm the connection and review the findings before sharing them.",
  ],
  [
    "Which projects are supported?",
    "RepoDeck recognizes patterns in JavaScript, TypeScript and Python projects, including Express routes and Python web apps. The details it finds depend on your files and frameworks.",
  ],
  [
    "Can I create a presentation without a repository?",
    "You need to connect a local project first. RepoDeck uses the scan to build your initial slides.",
  ],
  [
    "Can I edit generated slides?",
    "Yes. Change the text, upload images, adjust layouts and reorder slides in the editor.",
  ],
  [
    "Can I download editable PowerPoint files?",
    "Yes. Export a PPTX to keep editing in PowerPoint, or download a PDF to share.",
  ],
  [
    "How do free credits work?",
    "You start with three credits. Each successful deck generation uses one credit. Scanning, configuring and editing are free. Deleting a deck does not restore a credit.",
  ],
  [
    "Does RepoDeck upload my entire repository?",
    "No. The CLI scans locally and asks for approval to share findings and evidence references. Optional AI analysis can send selected project material to a provider. Review the transfer prompt before approving.",
  ],
  [
    "Can I reopen a saved presentation?",
    "Yes. Open your dashboard and choose a saved draft to continue editing.",
  ],
  [
    "Are premium designs available?",
    "Free accounts include standard designs. Premium designs are restricted. The planned ₹49 pack and its design access terms are still being finalized. Purchases are unavailable.",
  ],
];
export function FAQ() {
  const [open, setOpen] = useState(0);
  return (
    <section className={s.faq} id="faq">
      <div>
        <em>FAQ</em>
        <h2 className={s.title}>
          Good questions,
          <br />
          straight answers.
        </h2>
      </div>
      <div>
        {questions.map(([q, a], i) => (
          <div key={q}>
            <h3>
              <button
                aria-expanded={open === i}
                aria-controls={"answer-" + i}
                onClick={() => setOpen(open === i ? -1 : i)}
              >
                {q}
                <Plus aria-hidden />
              </button>
            </h3>
            <div id={"answer-" + i} aria-hidden={open !== i}>
              <p>{a}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Pixels() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(
      {
        motion: "(prefers-reduced-motion: no-preference)",
        still: "(prefers-reduced-motion: reduce)",
      },
      (context) => {
        // Draw the landing positions first, then scatter the same pixels above the viewport.
        const motion = context.conditions!.motion;
        let pixels: { x: number; y: number; color: string; speed: number }[] =
          [];
        let progress = 1;
        function draw() {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          for (const { x, y, color, speed } of pixels) {
            const offset = (1 - progress) * speed;
            const row = y / canvas.height - offset;
            const clearance = Math.max(0, 1 - Math.abs(row - 0.48) * 4);
            if (
              (x * 17 + y * 31) % 100 <
              clearance * Math.min(75, (1 - progress) * 400)
            )
              continue;
            ctx.fillStyle = color;
            ctx.fillRect(
              Math.round(x + offset * 15),
              Math.round(y - offset * canvas.height),
              1,
              1,
            );
          }
        }
        function resize() {
          canvas.width = innerWidth < 700 ? 72 : 180;
          canvas.height =
            Math.round(
              (canvas.width * canvas.clientHeight) / canvas.clientWidth,
            ) || 112;
          const h = canvas.height;
          pixels = [];
          for (let x = 0; x < canvas.width; x++)
            for (let y = 0; y < h; y++) {
              const right = x > canvas.width / 2;
              const u = right ? canvas.width - x : x;
              const v = y - h / 2;
              let color = (x + y) % 2 ? "#b3d2f8" : "#bbd8fa";
              if (canvas.width === 180) {
                // Two builders seated at laptops, mirrored across the footer.
                const inside = (l: number, t: number, w: number, d: number) =>
                  u >= l && u < l + w && v >= t && v < t + d;
                const shirt = right ? "#ffbea1" : "#c6d6be";
                const hair = right ? "#c6d6be" : "#ffbea1";
                if (
                  inside(13, -22, 10, 31) ||
                  inside(12, 6, 24, 3) ||
                  inside(18, 8, 3, 21) ||
                  inside(11, 28, 17, 2)
                )
                  color = "#bdd1bd";
                if (
                  inside(17, -16, 9, 21) ||
                  inside(19, 3, 16, 5) ||
                  inside(31, 6, 4, 22)
                )
                  color = shirt;
                if (
                  inside(19, -26, 7, 10) ||
                  inside(24, -9, 3, 8) ||
                  inside(26, -3, 8, 3) ||
                  inside(31, 28, 8, 2)
                )
                  color = hair;
                if (
                  inside(17, -29, 10, 5) ||
                  inside(17, -25, 5, right ? 15 : 5)
                )
                  color = shirt;
                if (
                  inside(27, 0, 14, 2) ||
                  inside(39 - Math.floor(v / 4), -11, 2, 12)
                )
                  color = "#e8ece6";
              }
              pixels.push({ x, y, color, speed: 0.25 + Math.random() * 1.35 });
            }
          draw();
        }
        const observer = new ResizeObserver(resize);
        observer.observe(canvas);
        if (motion)
          ScrollTrigger.create({
            trigger: canvas.parentElement!.parentElement,
            start: "top bottom",
            end: "bottom bottom",
            onUpdate: (self) => {
              progress = self.progress;
              draw();
            },
          });
        return () => observer.disconnect();
      },
    );
    return () => media.revert();
  }, []);
  return <canvas ref={ref} aria-hidden />;
}

export function Footer() {
  return (
    <footer className={s.footer}>
      <div>
        <Pixels />
        <p aria-label="Your code, ready to present.">
          {["Your", "code,", "ready", "to", "present."].map((word, i) => (
            <span
              aria-hidden
              key={word}
              style={{ animationDelay: i * 0.08 + "s" }}
            >
              {word}
            </span>
          ))}
        </p>
        <div className={s.end}>
          <div>
            <h2 className={s.title}>Start your deck here</h2>
            <em>
              Connect your project, create your deck and make it your own.
            </em>
            <Start />
          </div>
          <nav aria-label="Footer">
            <div>
              <Link href="/#why">Why RepoDeck</Link>
              <Link href="/#examples">Examples</Link>
              <Link href="/#how-it-works">How it works</Link>
            </div>
            <div>
              <Link href="/pricing">Pricing</Link>
              <Link href="/#faq">FAQ</Link>
              <Link href="/login">Sign in</Link>
            </div>
            <small>© RepoDeck {new Date().getFullYear()}</small>
          </nav>
        </div>
      </div>
    </footer>
  );
}

export function Closing() {
  return (
    <>
      <Pricing />
      <Roadmap />
      <FinalCTA />
      <FAQ />
      <Footer />
    </>
  );
}
