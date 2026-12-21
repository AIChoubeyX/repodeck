"use client";
import Link from "next/link";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { useRef, useState } from "react";
import Brand from "../shared/Brand";

const links = [
  ["Features", "/#features"],
  ["How it works", "/#how-it-works"],
  ["Pricing", "/pricing"],
] as const;
export function Navigation() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <header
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
          <Link href="/login" className="rd-signin">
            Sign in
          </Link>
          <Link href="/login" className="rd-btn rd-top-cta">
            Get started <ArrowUpRight aria-hidden size={16} />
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
