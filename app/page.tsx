import Header from "../components/Header";
import Footer from "../components/Footer";
import TimerHero from "../components/TimerHero";
import FeaturesShowcase from "@/components/FeaturesShowcase";
import CallToAction from "@/components/CallToAction";
import WhyCubeDev from "@/components/WhyCubeDev";
import Testimonials from "@/components/Testimonials";
import { OfflineGate } from "@/components/offline/OfflineGate";

export default function Home() {
  return (
    <OfflineGate variant="site" reason="This page needs the internet.">
      <Header />
      <main className="flex-1 overflow-x-hidden">
        <TimerHero />
        <FeaturesShowcase />
        <Testimonials />
        <WhyCubeDev />
        <CallToAction />
      </main>
      <Footer />
    </OfflineGate>
  );
}