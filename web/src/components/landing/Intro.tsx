"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  Layers,
  Terminal,
  FolderGit2,
  Scan,
  FileText,
  ArrowUpRight,
  Presentation,
  CodeXml,
  Image as Picture,
  Download,
  MousePointer2,
} from "lucide-react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import s from "./Intro.module.css";

const words = [
  "presentations",
  "project overviews",
  "architecture decks",
  "technical reports",
  "research slides",
  "project demos",
];
const colors = [
  "#bce6fb",
  "#fc8d64",
  "#c4f044",
  "#abc3ae",
  "#f5be75",
  "#e1f664",
];
const tiles = [
  "00 00 10 11 20 30 20 12 40 00 13",
  "34 30 40 30 00 15 00 36 00 36 50",
  "07 25 50 10 00 38 58 00 19 00 20",
];
const icons = [
  Terminal,
  FolderGit2,
  Scan,
  CodeXml,
  FileText,
  Presentation,
  Picture,
  Download,
];
const distractions = [
  "Where’s that file?",
  "Draw the diagram",
  "Read the repo again",
  "Explain the API",
  "Format every slide",
  "Copy that snippet",
  "Check the docs",
  "Move the diagram",
  "One last edit",
  "Review tomorrow!",
  "Export it again",
];
const steps = [
  ["Connect", "Open the terminal in VS Code"],
  ["Scan", "Find project files and routes"],
  ["Analyze", "Trace requests to the service"],
  ["Configure", "Choose your audience and theme"],
  ["Generate", "Build slides from the findings"],
  ["Dashboard", "Open your presentation"],
  ["Edit text", "Give the slide a clearer title"],
  ["Replace image", "Choose an orchard photo"],
  ["Reorder", "Move the API slide up"],
  ["Export", "Download a PDF or editable PPTX"],
];
function Corners() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <i key={i} className={s.corner} />
      ))}
    </>
  );
}
function Demo() {
  const [step, setStep] = useState(0);
  const [playing, play] = useState(true);
  const demo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearInterval(timer);
      if (entry.isIntersecting && !media.matches)
        timer = window.setInterval(
          () => setStep((i) => (i + 1) % steps.length),
          2300,
        );
    });
    observer.observe(demo.current!);
    return () => {
      observer.disconnect();
      clearInterval(timer);
    };
  }, [playing]);
  const pages = [
    "Harvest",
    "Project structure",
    "Harvest API",
    "Orchard records",
  ];
  if (step >= 8) pages.splice(1, 2, "Harvest API", "Project structure");
  return (
    <div
      ref={demo}
      className={s.demo}
      aria-label="Harvest product demonstration"
    >
      <div className={s.window}>
        <header>
          <Layers />
          RepoDeck <span>Harvest / Demo</span>
          <button onClick={() => play(!playing)}>
            {playing ? "Pause" : "Play"}
          </button>
        </header>
        <div className={s.screen} key={step}>
          {step < 3 ? (
            <div className={s.terminal}>
              <b>VS Code　 /　 Terminal</b>
              <p>
                harvest $ <span>repodeck init</span>
              </p>
              <p>✓ Connected to RepoDeck</p>
              {step >= 1 && (
                <p>Scanning src/App.tsx · routes.ts · service.ts</p>
              )}
              {step === 2 && (
                <p>
                  GET /harvests → listHarvests()
                  <br />
                  POST /harvests → recordHarvest()
                </p>
              )}
            </div>
          ) : step === 3 ? (
            <article>
              <h3>New presentation</h3>
              <p>Project　 Harvest</p>
              <p>Audience　 Developers</p>
              <p>Theme　 Light</p>
            </article>
          ) : step < 6 ? (
            <article>
              <h3>
                {step === 4 ? "Generating slides…" : "Your presentations"}
              </h3>
              <div className={s.cards}>
                {(step === 4 ? pages : ["Harvest"]).map((name) => (
                  <b key={name}>{name}</b>
                ))}
              </div>
            </article>
          ) : (
            <div className={s.editor}>
              <aside>
                {pages.map((name) => (
                  <b key={name}>{name}</b>
                ))}
              </aside>
              <article>
                <span>HARVEST / ENGINEERING</span>
                <h3>{step === 6 ? "Harvest API" : "Recording a harvest"}</h3>
                <p>POST /harvests passes the request body to recordHarvest.</p>
                {step >= 7 && (
                  <div className={s.picture} aria-label="Image placeholder">
                    <Picture /> Orchard.jpg
                  </div>
                )}
                {step === 9 && (
                  <b className={s.export}>
                    Export as PDF
                    <br />
                    Editable PowerPoint (.pptx)
                  </b>
                )}
              </article>
            </div>
          )}
          <MousePointer2 className={s.pointer} fill="black" stroke="white" />
        </div>
        <div className={s.controls}>
          <strong>{steps[step][1]}</strong>
          <div>
            {steps.map(([name], i) => (
              <button
                key={name}
                aria-pressed={step === i}
                onClick={() => {
                  play(false);
                  setStep(i);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Link className="rd-btn rd-primary" href="/dashboard">
        <ArrowUpRight size={16} />
        Get started for free
      </Link>
    </div>
  );
}

export function Intro() {
  const root = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(
      "(prefers-reduced-motion: no-preference)",
      () => {
        const q = gsap.utils.selector(root);
        const sel = (key: string) => q("." + s[key]);
        const timer = window.setInterval(() => {
          if (window.scrollY < window.innerHeight) setTick((i) => i + 1);
        }, 2650);
        const count = { n: 0 };
        gsap.to(count, {
          n: 100,
          duration: 0.55,
          onUpdate() {
            if (progress.current)
              progress.current.textContent =
                String(Math.round(count.n)).padStart(3, "0") + " %";
          },
        });
        const desktop = () => window.innerWidth > 800;
        const scrub = (key: string, start: string, end: string) => ({
          trigger: sel(key)[0],
          start,
          end,
          scrub: 0.4,
          invalidateOnRefresh: true,
        });
        gsap.to(sel("tile"), {
          xPercent: (i) => (i % 11 < 5 ? -215 : 215),
          yPercent: (i) => (i % 3) * 50 - 50,
          rotation: (i) => (i % 2 ? 90 : -90),
          opacity: 0,
          stagger: { from: "center", amount: 0.25 },
          scrollTrigger: { ...scrub("board", "top 33%", "bottom 12%"), start: 0 },
        });
        gsap.from(sel("core"), {
          y: () =>
            sel("anchor")[0].getBoundingClientRect().top -
            sel("orbit")[0].getBoundingClientRect().top -
            sel("orbit")[0].offsetHeight / 2 +
            sel("anchor")[0].offsetHeight / 2,
          scale: () =>
            sel("anchor")[0].offsetWidth / sel("core")[0].offsetWidth,
          rotation: -180,
          ease: "none",
          scrollTrigger: { ...scrub("why", "top bottom", "top 5%"), start: 0 },
        });
        gsap.from(sel("explanation"), {
          y: 32,
          opacity: 0,
          scrollTrigger: scrub("why", "top 21%", "top 4%"),
        });
        gsap.from(sel("satellite"), {
          scale: 0,
          rotation: -100,
          stagger: 0.05,
          scrollTrigger: scrub("orbit", "top 90%", "center 65%"),
        });
        gsap.to(sel("orbit"), {
          filter: "blur(10px)",
          scrollTrigger: scrub("problem", "top 100%", "top 50%"),
        });
        gsap.fromTo(
          sel("dark"),
          { scale: 0.87, borderRadius: 24 },
          {
            scale: 1,
            borderRadius: 0,
            scrollTrigger: scrub("problem", "top 95%", "top 0%"),
          },
        );
        gsap.from(sel("frame"), {
          width: () => (desktop() ? "65%" : "85%"),
          height: "40%",
          scrollTrigger: scrub("problem", "top 10%", "30% top"),
        });
        gsap.fromTo(
          sel("bubbles"),
          { autoAlpha: 0 },
          { autoAlpha: 1, scrollTrigger: scrub("problem", "10% top", "16% top") },
        );
        gsap.fromTo(
          sel("bubble"),
          { scale: 0, opacity: 0, y: 20 },
          {
            scale: 1,
            opacity: 1,
            y: 0,
            stagger: { from: "center", amount: 0.85 },
            scrollTrigger: scrub("problem", "10% top", "43% top"),
          },
        );
        gsap.to(sel("dark"), {
          width: "93.5%",
          borderBottomLeftRadius: 15,
          borderBottomRightRadius: 15,
          scrollTrigger: scrub("problem", "bottom 100%", "bottom 33%"),
        });
        gsap.from(sel("statement"), {
          scale: () => (desktop() ? 1.78 : 1.15),
          scrollTrigger: scrub("product", "top 40%", "top top"),
        });
        gsap.to(sel("pixel"), {
          opacity: 0,
          stagger: { from: "random", amount: 0.65 },
          scrollTrigger: scrub("product", "top 55%", "top -40%"),
        });
        gsap.from(sel("demo"), {
          yPercent: 15,
          scale: 0.86,
          scrollTrigger: scrub("demo", "top 105%", "top 10%"),
        });
        return () => clearInterval(timer);
      },
      root,
    );
    return () => media.revert();
  }, []);
  return (
    <div ref={root} className={s.intro}>
      <div className={s.loader} aria-hidden>
        <div>
          <Corners />
          <Layers />
        </div>
        <small ref={progress}>000 %</small>
      </div>
      <section className={s.hero}>
        <h1 aria-label="Your code as presentations">
          <span>Your code as</span>
          <span key={tick} aria-hidden>
            {words[tick % words.length]}
          </span>
        </h1>
        <p>
          Turn your software repository into a structured, editable presentation.
          <span> From your terminal to your next presentation, in one connected workflow.</span>
        </p>
      </section>
      <div aria-hidden>
        <div className={s.board}>
          <div className={s.tiles}>
            {tiles.flatMap((row, r) =>
              row.split(" ").map(([color, shape], c) => {
                const index = r * 11 + c;
                if (index === 16)
                  return <div className={s.anchor} key={index} />;
                const cycle = tick === 0 ? 0 : (tick + c + r) % 4;
                return (
                  <div
                    key={index}
                    className={s.tile}
                    style={
                      {
                        "--delay": 0.32 + Math.abs(c - 5) * 0.065 + "s",
                      } as CSSProperties
                    }
                  >
                    <div
                      className={s.block}
                      data-shape={cycle ? [4, 5, 6, 2][cycle] : shape}
                      style={{
                        background:
                          colors[cycle ? (index + tick) % 6 : Number(color)],
                        opacity:
                          [1, 9, 19, 26, 31].includes(index)
                            ? 0
                            : 1,
                        transform:
                          "rotate(" + (cycle ? cycle * 90 : 0) + "deg)",
                      }}
                    />
                  </div>
                );
              }),
            )}
            <div className={s.guides}>
              <Corners />
              {["Code", "Architecture", "Slides", "Export"].map((t) => (
                <small key={t}>{t}</small>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className={s.paper}>
        <section className={s.why} id="why">
          <div className={s.explanation}>
            <em>What is RepoDeck?</em>
            <h2>
              RepoDeck reads your project structure and code to build a
              technical presentation you can edit, from the first slide to the
              last.
            </h2>
          </div>
          <div className={s.orbit} aria-hidden>
            <div className={s.ring}>
              {icons.map((Icon, i) => (
                <div
                  key={i}
                  className={s.satellite}
                  style={
                    {
                      "--angle": i * 45 + "deg",
                      background: colors[[1, 0, 3, 2, 4, 0, 5, 4][i]],
                    } as CSSProperties
                  }
                >
                  <Icon />
                </div>
              ))}
            </div>
            <div className={s.core}>
              <Layers />
            </div>
          </div>
          <p>
            Walk your team through a new API or show your professor how your
            project works.
          </p>
        </section>
      </div>
      <div className={s.problem}>
        <section className={s.dark} data-dark-intro="">
          <div className={s.frame}>
            <Corners />
            <h2>
              So much to do
              <br />
              before you
              <br />
              can present
            </h2>
            <div className={s.bubbles}>
              {distractions.map((text) => (
                <span className={s.bubble} key={text}>
                  {text}
                </span>
              ))}
            </div>
            <p>
              so little time
              <br />
              to explain
              <br />
              what you built
            </p>
          </div>
        </section>
      </div>
      <section id="how-it-works" className={s.product}>
        <div className={s.pixels} aria-hidden>
          {Array.from({ length: 63 }, (_, i) => (
            <i key={i} className={s.pixel} />
          ))}
        </div>
        <h2 className={s.statement}>That’s why we built RepoDeck</h2>
        <Demo />
      </section>
    </div>
  );
}
