import { LoaderCircle } from "lucide-react";

export default function Loading() {
  return (
    <main className="rd-state">
      <div role="status">
        <LoaderCircle
          className="motion-safe:animate-spin mx-auto mb-4 text-violet-400"
          aria-hidden
        />
        Loading RepoDeck…
      </div>
    </main>
  );
}
