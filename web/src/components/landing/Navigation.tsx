"use client";
import Link from "next/link";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Brand from "../shared/Brand";

const links = [
  ["Why RepoDeck", "/#why"],
  ["Examples", "/#examples"],
  ["How it works", "/#how-it-works"],
  ["Pricing", "/#pricing"],
] as const;
export function Navigation() {
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = header.current!;
    const dark = document.querySelector("[data-dark-intro]");
    const update = () => {
      el.classList.toggle("rd-compact", window.scrollY > 90);
      const rect = dark?.getBoundingClientRect();
      el.classList.toggle(
        "rd-invert",
        Boolean(rect && rect.top < 40 && rect.bottom > 40),
      );
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <header
      ref={header}
      className="rd-header"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <a href="#main" className="rd-skip">
        Skip to content
      </a>
      <div className="rd-wrap rd-topbar">
        <Brand />
        <nav className="rd-toc" aria-label="Main">
          {links.map(([label, path]) => (
            <Link href={path} key={path}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="rd-top-actions">
          <Link href="/dashboard" className="rd-btn rd-top-cta">
            <i>
              <ArrowUpRight aria-hidden size={16} strokeWidth={2.5} />
            </i>
            <span>Get started for free</span>
          </Link>
          <button
            type="button"
            ref={toggle}
            className="rd-menu"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-controls="rd-mobile"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>
      <nav
        aria-label="Mobile"
        hidden={!open}
        className="rd-mobile"
        id="rd-mobile"
      >
        {[...links, ["Sign in", "/login"]].map(([label, path]) => (
          <Link href={path} key={path} onClick={() => setOpen(false)}>
            {label}
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        ))}
      </nav>
    </header>
  );
}
