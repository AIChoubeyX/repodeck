"use client";
import { useState, useSyncExternalStore } from "react";
import {
  PanelLeft,
  FilePenLine,
  Presentation,
  PanelsTopLeft,
  Sun,
  Moon,
  ChevronsUpDown,
} from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CircleAlert,
  Coins,
  LayoutDashboard,
  Terminal,
  UserRound,
} from "lucide-react";
import { LogoutButton } from "@/modules/auth/LogoutButton";
import Brand from "@/components/shared/Brand";
import s from "./workspace.module.css";

import type { Member } from "@/modules/users";

function Avatar({ member }: { member: Member }) {
  const initial = Array.from(member.name.trim() || member.email || "?")[0];
  return (
    <span aria-hidden="true" className={s.avatar}>
      {initial?.toUpperCase()}
    </span>
  );
}

const nav = [
  ["/dashboard", "Overview", LayoutDashboard],
  ["/dashboard?view=all", "Presentations", Presentation],
  ["/dashboard?view=draft", "Drafts", FilePenLine],
  ["/dashboard?view=templates", "Templates", PanelsTopLeft],
  ["/new", "Connect CLI", Terminal],
  ["/account", "Account", UserRound],
] as const;

function getTheme() {
  try {
    return localStorage.getItem("studio-theme") === "light";
  } catch {
    return false;
  }
}
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
export function Workspace({
  active,
  editor = false,
  member,
  children,
}: {
  active: string;
  editor?: boolean;
  member: Member;
  children: ReactNode;
}) {
  const stored = useSyncExternalStore(subscribe, getTheme, () => false);
  const [override, setOverride] = useState<boolean>();
  const light = override ?? stored;
  const [collapsed, collapse] = useState(false);
  const [mobile, show] = useState(false);
  const ThemeIcon = light ? Moon : Sun;
  const theme = light ? "light" : "dark";
  if (editor)
    return (
      <main className={s.shell} data-theme={theme}>
        {children}
      </main>
    );
  return (
    <div className={s.shell} data-theme={theme} data-collapsed={collapsed}>
      <div className={s.mobile}>
        <Brand />
        <button
          aria-label="Toggle navigation"
          aria-expanded={mobile}
          onClick={() => show(!mobile)}
        >
          <PanelLeft size={20} />
        </button>
      </div>
      <header className={s.header} data-open={mobile}>
        <div className={s.top}>
          <Brand />
          <button
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft size={17} />
          </button>
        </div>
        <nav aria-label="Workspace">
          {nav.map(([href, title, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-label={title}
              title={title}
              aria-current={active === href ? "page" : undefined}
              onClick={() => show(false)}
            >
              <Icon size={17} />
              <span>{title}</span>
            </Link>
          ))}
        </nav>
        <div className={s.controls}>
          <button
            title={light ? "Dark theme" : "Light theme"}
            onClick={() => {
              setOverride(!light);
              try {
                localStorage.setItem("studio-theme", light ? "dark" : "light");
              } catch {
                /* Session only */
              }
            }}
          >
            <ThemeIcon size={17} />
            <span>{light ? "Dark theme" : "Light theme"}</span>
          </button>
          <Link className={s.balance} href="/pricing" title="Upgrade">
            <Coins size={17} />
            <span>
              {member.credits === null
                ? "Pricing"
                : member.credits +
                  (member.credits === 1 ? " credit" : " credits")}
              <small>Free plan</small>
            </span>
            <span>Upgrade</span>
          </Link>
          <details
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.open = false;
                e.currentTarget.querySelector("summary")?.focus();
              }
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.open = false;
            }}
          >
            <summary aria-label="Profile menu">
              <Avatar member={member} />
              <span>{member.name || member.email}</span>
              <ChevronsUpDown size={15} />
            </summary>
            <div>
              <Link href="/account">
                <UserRound size={16} /> Account settings
              </Link>
              <LogoutButton className={s.logout} />
            </div>
          </details>
        </div>
      </header>
      <main className={active === "/playground" ? s.studio : s.main}>
        {(member.unavailable || member.credits === null) && (
          <p role="status" className={s.notice}>
            <CircleAlert size={18} aria-hidden="true" />
            Your profile or credit balance is unavailable. Check the database
            setup or try again later.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}

export function Account({ member }: { member: Member }) {
  return (
    <section className={s.account}>
      <p className={s.kicker}>Personal workspace</p>
      <h1>Account settings</h1>
      <div className={s.profile}>
        <Avatar member={member} />
        <div>
          <h2>{member.name || "Google account"}</h2>
          <p>{member.email}</p>
        </div>
      </div>
      <dl>
        <div>
          <dt>Sign-in method</dt>
          <dd>Google</dd>
        </div>
        <div>
          <dt>Free presentation credits</dt>
          <dd>{member.credits ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Purchased credits</dt>
          <dd>{member.credits === null ? "Unavailable" : 0}</dd>
        </div>
      </dl>
      <p>
        Google manages your sign-in identity. Connecting a repository and saving
        a draft use no credits.
      </p>
      <Link className={s.textLink} href="/pricing">
        View pricing <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </section>
  );
}
