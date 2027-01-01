import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { OfflineGate } from "@/components/offline/OfflineGate";
import { WcaToolsLanding } from "@/components/wca-tools";

export default function WcaToolsPage() {
  return (
    <OfflineGate variant="site" reason="WCA Tools need the internet to look up results.">
      <div className="min-h-screen bg-(--background) flex flex-col">
        <Header />
        <main className="flex-1">
          <WcaToolsLanding />
        </main>
        <Footer />
      </div>
    </OfflineGate>
  );
}
