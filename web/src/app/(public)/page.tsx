import { Navigation } from "@/components/landing/Navigation";
import { Intro } from "@/components/landing/Intro";
import { Showcase } from "@/components/landing/Showcase";
import { Closing } from "@/components/landing/Closing";

export default function Home() {
  return (
    <div className="rd-public">
      <Navigation />
      <main id="main">
        <Intro />
        <Showcase />
        <Closing />
      </main>
    </div>
  );
}
