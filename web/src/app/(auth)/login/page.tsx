import { ArrowLeft, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/shared/Brand";
import { GoogleButton } from "@/modules/auth/GoogleButton";
import { safeDestination } from "@/lib/security/redirect";
import { currentSession } from "@/modules/auth";
export const metadata = { title: "Sign in" };
export const runtime = "nodejs";
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const destination = safeDestination((await searchParams).next);
  if (await currentSession()) redirect(destination);
  return (
    <div className="rd-public rd-login">
      <header className="rd-wrap">
        <Brand />
        <Link href="/">
          <ArrowLeft size={16} aria-hidden />
          Back home
        </Link>
      </header>
      <main>
        <section className="rd-login-box">
          <div className="rd-label">Developer preview</div>
          <h1>Welcome to RepoDeck</h1>
          <p>
            Sign in or create an account to connect your terminal and configure
            your presentation.
          </p>
          <GoogleButton destination={destination} />
          <small>
            <ShieldCheck size={17} aria-hidden />
            Google sign-in through Firebase
          </small>
        </section>
      </main>
    </div>
  );
}
