"use client";

/**
 * Online-only features, offline: say so up front instead of showing a page
 * that never loads or controls that fail after the fact.
 *
 * <OfflineGate> shows a notice instead of the page. A page that was already in
 * use when the connection dropped is only hidden behind it, so what the user
 * typed is there again when the connection returns.
 * `useIsOffline()` (OfflineSyncProvider) is for disabling single controls.
 */
import { useId, useState, type ReactNode } from "react";
import { BarChart3, Calculator, CloudOff, GraduationCap, Timer } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { CalloutCard } from "@/components/ui/CalloutCard";
import { CardIcon } from "@/components/ui/Card";
import { cardClasses } from "@/components/ui/card-styles";
import { cx } from "@/lib/cx";
import { Alert } from "@/components/ui/Alert";
import { useConnectivity, useIsOffline, useNetwork } from "./OfflineSyncProvider";

export { useIsOffline } from "./OfflineSyncProvider";

/* -------------------------------------------------------------- choices */

export interface OfflineChoice {
  href: string;
  icon: ReactNode;
  title: string;
  detail: string;
}

/** What keeps working offline (the pages in lib/offline/offline-pages.ts). */
export const OFFLINE_FEATURES: OfflineChoice[] = [
  {
    href: "/cube-lab/timer",
    icon: <Timer aria-hidden />,
    title: "Timer",
    detail: "Record solves. They are saved on this device and sync when you reconnect.",
  },
  {
    href: "/cube-lab/statistics",
    icon: <BarChart3 aria-hidden />,
    title: "Statistics",
    detail: "View averages and progress for the solves stored on this device.",
  },
  {
    href: "/cube-lab/algorithm-trainer/practice?mode=due",
    icon: <GraduationCap aria-hidden />,
    title: "Algorithm practice",
    detail: "Review and learn the algorithms stored on this device.",
  },
  {
    href: "/wca-tools/average-calculator",
    icon: <Calculator aria-hidden />,
    title: "Average calculator",
    detail: "Calculate averages and the time needed to reach a target.",
  },
];

/**
 * Places to go instead, as cards like the trainer's practice modes. Plain
 * links: offline, a full page load is what the service worker can answer.
 */
export function OfflineChoices({
  choices = OFFLINE_FEATURES,
  heading = "Available offline",
}: {
  choices?: OfflineChoice[];
  heading?: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="type-overline">
        {heading}
      </h2>
      <ul
        className={cx(
          "grid gap-3 sm:gap-4",
          choices.length === 3 ? "md:grid-cols-3" : choices.length > 1 && "sm:grid-cols-2",
        )}
      >
        {choices.map((choice) => (
          <li key={choice.href} className="min-w-0">
            <a
              href={choice.href}
              className={cardClasses({ variant: "interactive", className: "block h-full" })}
            >
              <div className="flex items-start gap-3">
                <CardIcon>{choice.icon}</CardIcon>
                <div className="min-w-0 flex-1">
                  <h3 className="type-card-title">{choice.title}</h3>
                  <p className="type-caption mt-1">{choice.detail}</p>
                </div>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ----------------------------------------------------------------- gate */

/** The offline notice and the choices, without any page chrome. */
export function OfflineNotice({
  reason,
  choices,
  choicesHeading,
}: {
  reason: string;
  choices?: OfflineChoice[];
  choicesHeading?: string;
}) {
  return (
    <div className="space-y-4 sm:space-y-6">
      <CalloutCard
        tone="warning"
        icon={<CloudOff aria-hidden />}
        title="You're offline"
        description={`${reason} The page will load automatically when your connection is restored.`}
      />
      <OfflineChoices choices={choices} heading={choicesHeading} />
    </div>
  );
}

export interface OfflineGateProps {
  /**
   * One sentence: what needs the internet, and why if it helps, e.g.
   * "Coach needs the internet to load your plan and goals." The notice adds
   * that the page comes back by itself.
   */
  reason: string;
  /** Replaces the default places to go instead. */
  choices?: OfflineChoice[];
  choicesHeading?: string;
  /**
   * `app`: inside the Cube Lab shell (the default).
   * `site`: a public page; brings the site header and footer.
   * `inline`: inside a page that already has its own width and padding.
   */
  variant?: "app" | "site" | "inline";
  /**
   * What "offline" means here. `live` (default for app and inline): the
   * connection Cube Lab runs on. `site` (default for site): the network
   * itself; for pages that don't use the live connection.
   */
  basis?: "live" | "site";
  /**
   * For something under way that must not be covered, such as a running round:
   * if the connection drops, the page stays in view under a banner.
   */
  keepInView?: boolean;
  children: ReactNode;
}

/** Shows `children` online and the offline notice otherwise. */
export function OfflineGate(props: OfflineGateProps) {
  const basis = props.basis ?? (props.variant === "site" ? "site" : "live");
  return basis === "site" ? <SiteGate {...props} /> : <LiveGate {...props} />;
}

/** Cube Lab features run on the live connection, so that is what counts. */
function LiveGate(props: OfflineGateProps) {
  const offline = useIsOffline();
  const { online } = useConnectivity();
  const [wasLive, setWasLive] = useState(false);
  if (online && !wasLive) setWasLive(true);
  return <GateBody {...props} offline={offline} inUse={wasLive} />;
}

/** Pages that only need the network, not the live connection. */
function SiteGate(props: OfflineGateProps) {
  const network = useNetwork();
  const [wasUp, setWasUp] = useState(false);
  if (network === "up" && !wasUp) setWasUp(true);
  return <GateBody {...props} offline={network === "down"} inUse={wasUp} />;
}

function GateBody({
  reason,
  choices,
  choicesHeading,
  variant,
  keepInView = false,
  children,
  offline,
  inUse,
}: OfflineGateProps & { offline: boolean; inUse: boolean }) {
  const covered = offline && !(inUse && keepInView);
  // The same shape in every state, so a page in use never remounts.
  return (
    <>
      {covered && (
        <GateNotice
          reason={reason}
          choices={choices}
          choicesHeading={choicesHeading}
          variant={variant}
        />
      )}
      {offline && !covered && (
        <div className={variant === "inline" ? "mb-4" : "container-responsive pt-4"}>
          <Alert tone="warning" title="You're offline">
            {reason} You can continue, but results are only saved once your connection is
            restored.
          </Alert>
        </div>
      )}
      {(!offline || inUse) && (
        <div key="page" className={covered ? "hidden" : "contents"}>
          {children}
        </div>
      )}
    </>
  );
}

function GateNotice({
  reason,
  choices,
  choicesHeading,
  variant,
}: Pick<OfflineGateProps, "reason" | "choices" | "choicesHeading" | "variant">) {
  const notice = (
    <OfflineNotice reason={reason} choices={choices} choicesHeading={choicesHeading} />
  );
  if (variant === "inline") return notice;
  if (variant === "site") {
    return (
      <>
        <Header />
        <main className="flex-1">
          <div className="container-responsive py-8 md:py-12 max-w-4xl mx-auto">{notice}</div>
        </main>
        <Footer />
      </>
    );
  }
  return (
    <div className="container-responsive py-4 md:py-8">
      <div className="max-w-4xl mx-auto">{notice}</div>
    </div>
  );
}

/**
 * Settings that save to the account can't change offline (a change made now
 * would be overwritten by the account's copy on reconnect). This disables
 * every control inside it while offline; the page says why once, above.
 */
export function OfflineFieldset({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const offline = useIsOffline();
  return (
    <fieldset
      disabled={offline}
      // No margin reset here: it would cancel the gap to the next card.
      className={cx("min-w-0 disabled:opacity-60", className)}
    >
      {children}
    </fieldset>
  );
}
