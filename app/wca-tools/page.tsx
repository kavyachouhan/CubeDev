import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { WcaToolsLanding } from "@/components/wca-tools";

export default function WcaToolsPage() {
  return (
    <div className="min-h-screen bg-(--background) flex flex-col">
      <Header />
      <main className="flex-1">
        <WcaToolsLanding />
      </main>
      <Footer />
    </div>
  );
}
