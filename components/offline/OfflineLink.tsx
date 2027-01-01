"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { UNAVAILABLE_OFFLINE, worksOffline } from "@/lib/offline/offline-pages";
import { useIsOffline, useNetwork } from "./OfflineSyncProvider";

type OfflineLinkProps = Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  /** Inside Cube Lab, losing the live connection counts as offline too. */
  live?: boolean;
  /** Keep its normal look when disabled (the logo). */
  quiet?: boolean;
};

/**
 * A link that is disabled while offline unless its page works offline
 * (lib/offline/offline-pages.ts). Use it for menus and other navigation.
 */
export function OfflineLink({ live, quiet, href, children, ...props }: OfflineLinkProps) {
  const network = useNetwork();
  const offline = useIsOffline();
  const blocked = (network === "down" || (live === true && offline)) && !worksOffline(href);
  if (!blocked) {
    return (
      <Link href={href} {...props}>
        {children}
      </Link>
    );
  }
  return (
    <span
      role="link"
      aria-disabled="true"
      aria-current={props["aria-current"]}
      title={UNAVAILABLE_OFFLINE}
      className={cx(props.className, "cursor-not-allowed no-underline!", !quiet && "opacity-50")}
    >
      {children}
    </span>
  );
}
