import type { ReactNode } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";

/** Page frame shared by the Privacy Policy and the Terms of Service. */
export function LegalPage({
  title,
  lastUpdated,
  children,
}: {
  title: ReactNode;
  lastUpdated: string;
  children: ReactNode;
}) {
  return (
    <>
      <Header />
      <main className="flex-1 bg-(--background)">
        <div className="container-responsive py-12 md:py-16">
          <div className="max-w-4xl mx-auto">
            <div className="timer-card">
              <div className="mb-8">
                <h1 className="text-3xl font-bold text-primary mb-2">{title}</h1>
                <p className="text-muted-foreground">Last updated: {lastUpdated}</p>
              </div>
              <div className="prose-chat max-w-none space-y-8">{children}</div>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold text-primary">{title}</h2>
      {children}
    </section>
  );
}

export function LegalText({ children }: { children: ReactNode }) {
  return <p className="text-foreground leading-relaxed">{children}</p>;
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="space-y-2 text-foreground ml-4">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="text-primary underline">
      {children}
    </a>
  );
}
