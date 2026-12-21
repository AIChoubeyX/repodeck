"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Terminal,
  GitFork,
  UserRound,
  CheckCircle2,
  CircleX,
} from "lucide-react";
import Brand from "@/components/shared/Brand";
import s from "./project.module.css";

export function ConfirmTerminal({
  id,
  name,
  email,
  pending,
}: {
  id: string;
  name: string;
  email: string;
  pending: boolean;
}) {
  const [state, setState] = useState<
    "pending" | "closed" | "approved" | "rejected"
  >(pending ? "pending" : "closed");
  const [match, setMatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function decide(approve: boolean) {
    setBusy(true);
    setError(false);
    try {
      const result = await fetch("/api/v1/cli/decision", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-repodeck-request": "session",
        },
        body: JSON.stringify({ id, approve }),
      });
      if ([404, 409, 410].includes(result.status)) setState("closed");
      else if (result.ok) setState(approve ? "approved" : "rejected");
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={s.connection}>
      <Brand />
      <section className={s.confirm}>
        {state === "pending" ? (
          <>
            <div aria-hidden className={s.diagram}>
              <Terminal />
              <GitFork />
              <UserRound />
            </div>
            <h1>Connect your terminal?</h1>
            <p>
              Approval shares the email below with this terminal and enables one
              repository transfer. You’ll review and approve the transfer
              separately in the CLI.
            </p>
            <div className={s.identity}>
              <UserRound aria-hidden />
              <div>
                <strong>{name}</strong>
                <p>{email}</p>
              </div>
            </div>
            <div className={s.request}>
              Terminal request ID<code>{id}</code>
            </div>
            <label className={s.check}>
              <input
                type="checkbox"
                checked={match}
                disabled={busy}
                onChange={(e) => setMatch(e.target.checked)}
              />
              I started this request and the ID matches my terminal.
            </label>
            {error && (
              <p className={s.error} role="alert">
                Couldn’t confirm the request. Check your connection and refresh
                this page.
              </p>
            )}
            <div className={s.buttons}>
              <button
                className="rd-btn rd-secondary"
                disabled={busy}
                onClick={() => decide(false)}
              >
                Reject
              </button>
              <button
                className="rd-btn rd-primary"
                disabled={!match || busy}
                onClick={() => decide(true)}
              >
                Approve
              </button>
            </div>
          </>
        ) : (
          <div role="status">
            {state === "approved" ? (
              <>
                <CheckCircle2 aria-hidden />
                <h1>Terminal approved</h1>
                <p>
                  Return to your terminal to review the transfer and decide what
                  to send.
                </p>
              </>
            ) : (
              <>
                <CircleX aria-hidden />
                <h1>
                  {state === "closed"
                    ? "Request unavailable"
                    : "Request rejected"}
                </h1>
                <p>
                  {state === "closed"
                    ? "This request is invalid, expired or already handled."
                    : "You declined this connection."}{" "}
                  Start a fresh request in your terminal to connect.
                </p>
                <Link className="rd-btn rd-secondary" href="/new">
                  Connection instructions
                </Link>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
