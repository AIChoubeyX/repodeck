import Link from "next/link";

export default function Brand() {
  return (
    <Link href="/" aria-label="RepoDeck home" className="rd-brand">
      <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden>
        <path
          fill="currentColor"
          d="M2 8 18 0l16 8-16 8zm0 10 5-2.5L18 21l11-5.5 5 2.5-16 8zm0 10 5-2.5L18 31l11-5.5 5 2.5-16 8z"
        />
      </svg>
      RepoDeck
    </Link>
  );
}
