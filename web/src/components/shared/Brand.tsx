import Link from "next/link";

export default function Brand() {
  return (
    <Link href="/" aria-label="RepoDeck home" className="rd-brand">
      <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden>
        <path d="m2 24 16 8 16-8v4l-16 8-16-8z" fill="#7651ED" />
        <path d="m2 16 16 8 16-8v5l-16 8-16-8z" fill="#9F81FF" />
        <path d="M2 12V8l16-8 16 8v4l-16 8z" fill="#C4B2FF" />
        <path d="m2 8 16 8 16-8v4l-16 8-16-8z" fill="#9971FF" />
      </svg>
      RepoDeck
    </Link>
  );
}
