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
  ["/dashboard", "Dashboard", LayoutDashboard],
  ["/new", "Connect CLI", Terminal],
  ["/account", "Account", UserRound],
] as const;

export function Workspace({
  active,
  member,
  children,
}: {
  active: string;
  member: Member;
  children: ReactNode;
}) {
  return (
    <div className={s.shell}>
      <header className={s.header}>
        <Brand />
        <nav aria-label="Workspace">
          {nav.map(([href, title, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={active === href ? "page" : undefined}
            >
              <Icon size={16} aria-hidden="true" />
              {title}
            </Link>
          ))}
        </nav>
        <div className={s.controls}>
          <Link className={s.balance} href="/pricing">
            <Coins size={16} aria-hidden="true" />
            {member.credits === null
              ? "Pricing"
              : `${member.credits} ${member.credits === 1 ? "credit" : "credits"}`}
          </Link>
          <Link
            href="/account"
            aria-label={`Account settings for ${member.name || member.email}`}
          >
            <Avatar member={member} />
          </Link>
          <LogoutButton className={s.logout} />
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
