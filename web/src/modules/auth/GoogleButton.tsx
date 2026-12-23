"use client";
import { useState } from "react";
import { googleLogin } from "@/lib/firebase/browser";
import { safeDestination } from "@/lib/security/redirect";
export function GoogleButton({ destination }: { destination: string }) {
  const [busy, set] = useState(false);
  const [message, say] = useState("");
  async function run() {
    set(true);
    say("");
    try {
      await googleLogin();
      window.location.replace(safeDestination(destination));
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (err instanceof Error && err.message === "unavailable") {
        say(
          "The server couldn’t verify your Google sign-in. Please try again shortly.",
        );
        set(false);
        return;
      }
      say(
        code === "auth/popup-closed-by-user" ||
          code === "auth/cancelled-popup-request"
          ? "Sign-in cancelled. You can try again."
          : code === "auth/popup-blocked"
            ? "Allow pop-ups for this site and try again."
            : err instanceof Error && err.message === "busy"
              ? "Too many attempts. Please wait a minute."
              : "Sign-in is unavailable. Check your connection or contact the site owner.",
      );
      set(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-white px-4 py-3.5 text-base font-semibold text-neutral-950 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-400 disabled:opacity-70"
        disabled={busy}
        onClick={run}
        aria-busy={busy}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.6 12.23c0-.75-.07-1.47-.19-2.16H12v4.09h5.94a5.08 5.08 0 0 1-2.2 3.34v2.65h3.57c2.09-1.92 3.29-4.75 3.29-7.92Z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.67l-3.56-2.76c-.99.66-2.24 1.05-3.72 1.05-2.86 0-5.28-1.93-6.15-4.53H2.17v2.85A11 11 0 0 0 12 23Z"
          />
          <path
            fill="#FBBC05"
            d="M5.85 14.09a6.61 6.61 0 0 1 0-4.18V7.06H2.17a11 11 0 0 0 0 9.88Z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.07.56 4.21 1.65l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.83 6.06l3.68 2.85C6.72 7.31 9.14 5.38 12 5.38Z"
          />
        </svg>
        {busy ? "Signing in…" : "Continue with Google"}
      </button>
      {message && <p role="alert">{message}</p>}
    </>
  );
}
