"use client";
import Link from "next/link";
export default function ErrorBoundary({ reset }: { reset: () => void }) {
  return (
    <main className="rd-state">
      <section role="alert">
        <h1 className="text-2xl font-semibold">We couldn’t load this page</h1>
        <p className="text-zinc-400 my-4">Please try again in a moment.</p>
        <button className="rd-btn rd-primary" onClick={reset}>
          Try again
        </button>
        <Link href="/" className="block underline mt-6">
          Back home
        </Link>
      </section>
    </main>
  );
}
