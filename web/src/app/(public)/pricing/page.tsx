import { Navigation } from "@/components/landing/Navigation";
import { FAQ, Footer, Pricing } from "@/components/landing/Closing";
export const metadata = { title: "Pricing" };
export default function PricingPage() {
  return (
    <div className="rd-public">
      <Navigation />
      <main id="main" style={{ paddingTop: 90 }}>
        <Pricing standalone />
        <div className="rd-band">
          <FAQ />
        </div>
      </main>
      <Footer />
    </div>
  );
}
