"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/lib/firebase/browser";
export function LogoutButton({ className }: { className?: string }) {
  const [busy, set] = useState(false),
    [failed, error] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={busy}
        aria-label="Sign out"
        onClick={async () => {
          set(true);
          error(false);
          try {
            await logout();
            window.location.replace("/");
          } catch {
            error(true);
            set(false);
          }
        }}
      >
        <LogOut aria-hidden size={16} />
        <span>{busy ? "Signing out…" : "Sign out"}</span>
      </button>
      {failed && <span role="alert">Sign out failed. Retry.</span>}
    </>
  );
}
