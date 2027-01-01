"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { Box, LogOut, Menu, MessageSquare, Settings, User, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { isolateKeys, useMounted, useOverlay } from "@/components/ui/overlay";
import { wcaSignInHref } from "@/lib/wca-config";
import { useUser } from "@/components/UserProvider";
import { useNetwork, useSignOut } from "@/components/offline/OfflineSyncProvider";
// Offline, links to pages that need a connection are disabled.
import { OfflineLink as Link } from "@/components/offline/OfflineLink";
import { getAvatarUrl } from "@/lib/avatar";
import UserDropdown from "@/components/UserDropdown";
import { useLogo } from "@/lib/use-logo";
import { useFeedback } from "@/components/feedback/FeedbackProvider";

const mobileLinkClass =
  "flex items-center gap-3 px-4 py-3 min-h-11 disabled:opacity-50 disabled:cursor-not-allowed text-(--text-secondary) hover:text-(--text-primary) hover:bg-(--surface-elevated) rounded-(--radius-control) transition-colors font-inter";

export default function Header() {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [lastScrollY, setLastScrollY] = useState(0);
  const { user } = useUser();
  const signOut = useSignOut();
  const offline = useNetwork() === "down";
  const logoSrc = useLogo();
  const { entryFor, openFeedback } = useFeedback();
  const headerEntry = entryFor("header");
  const menuEntry = entryFor("userMenu");
  // Don't list the same form twice in the mobile panel.
  const accountEntry = menuEntry && menuEntry.form._id !== headerEntry?.form._id ? menuEntry : null;
  const navLinkClass = (active: boolean) =>
    `text-base font-medium transition-all duration-200 font-button disabled:opacity-50 disabled:cursor-not-allowed ${
      active
        ? "text-(--primary) underline decoration-(--primary) underline-offset-4"
        : "text-(--text-secondary) hover:text-(--primary) hover:underline decoration-(--primary) underline-offset-4"
    }`;
  const mounted = useMounted();
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMobileMenuOpen(false), []);

  // Scroll lock, Escape and focus trap come from the shared overlay system.
  useOverlay({
    open: mobileMenuOpen,
    onClose: closeMenu,
    panelRef,
    returnFocusRef: toggleRef,
  });

  // Close on any navigation (including back/forward), not only link clicks.
  useEffect(() => {
    closeMenu();
  }, [pathname, closeMenu]);

  // Close when the viewport grows into the desktop layout.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const query = window.matchMedia("(min-width: 768px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) closeMenu();
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [mobileMenuOpen, closeMenu]);

  // Hide/show header on scroll
  useEffect(() => {
    const controlHeader = () => {
      const currentScrollY = window.scrollY;
      const scrollDifference = Math.abs(currentScrollY - lastScrollY);

      // Only trigger if scrolled more than 5px to avoid jitter
      if (scrollDifference < 5) return;

      // Show header when scrolling up or at the top
      if (currentScrollY < lastScrollY || currentScrollY < 10) {
        setIsVisible(true);
      }
      // Hide header when scrolling down (but not if at the very top or mobile menu is open)
      else if (
        currentScrollY > lastScrollY &&
        currentScrollY > 80 &&
        !mobileMenuOpen
      ) {
        setIsVisible(false);
      }

      setLastScrollY(currentScrollY);
    };

    window.addEventListener("scroll", controlHeader);
    return () => window.removeEventListener("scroll", controlHeader);
  }, [lastScrollY, mobileMenuOpen]);

  const handleWCASignIn = () => {
    window.location.href = wcaSignInHref();
  };

  const navItems = [
    { name: "Home", href: "/" },
    { name: "Cubers", href: "/cuber" },
    { name: "WCA Tools", href: "/wca-tools" },
    { name: "About", href: "/about" },
    { name: "Contact", href: "/contact" },
  ];

  /** The URL decides what's active, so it survives reloads and back/forward. */
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  const mobilePanel = (
    // Portaled to <body>: the header carries a transform, which would make a
    // fixed child position against the header instead of the viewport. The
    // panel starts below the 64px bar so the bar (and its close button)
    // stays visible, and the page underneath never moves.
    <div
      className="md:hidden fixed inset-x-0 top-16 bottom-0 z-(--z-drawer)"
      data-testid="mobile-nav"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close menu"
        className="absolute inset-0 w-full h-full scrim animate-scrim-in cursor-default"
        onClick={closeMenu}
      />
      <div
        ref={panelRef}
        id="mobile-nav-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Site navigation"
        tabIndex={-1}
        {...isolateKeys}
        className="relative max-h-full overflow-y-auto overscroll-contain bg-(--surface) border-b border-(--border) pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-menu-in focus:outline-none"
      >
        <div className="container-responsive flex flex-col space-y-4">
          {navItems.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              onClick={closeMenu}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`px-4 py-2 min-h-11 flex items-center text-lg font-medium transition-all duration-200 font-button ${
                isActive(item.href)
                  ? "text-(--primary) underline decoration-(--primary) underline-offset-4"
                  : "text-(--text-secondary) hover:text-(--primary) hover:underline decoration-(--primary) underline-offset-4"
              }`}
            >
              {item.name}
            </Link>
          ))}
          {headerEntry && (
            <button
              type="button"
              disabled={offline}
              onClick={() => {
                closeMenu();
                openFeedback(headerEntry.form.slug);
              }}
              className={`px-4 py-2 min-h-11 flex items-center gap-2 text-left text-lg ${navLinkClass(false)}`}
            >
              <MessageSquare className="w-4 h-4" aria-hidden />
              {headerEntry.label}
            </button>
          )}

          {/* Mobile User Authentication Section */}
          {user ? (
            <div className="mx-4 space-y-4">
              <div className="flex items-center gap-3 px-4 py-3 bg-(--surface-elevated) rounded-(--radius-control)">
                {user.avatar && (
                  <Image
                    src={getAvatarUrl(user.avatar) ?? ""}
                    alt={`${user.name}'s avatar`}
                    width={40}
                    height={40}
                    className="w-10 h-10 rounded-full object-cover"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-base font-semibold text-(--text-primary) font-button truncate">
                    {user.name}
                  </div>
                  {user.wcaId && (
                    <div className="text-sm text-(--text-secondary) font-inter">
                      {user.wcaId}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Link href="/cube-lab/timer" onClick={closeMenu} className={mobileLinkClass}>
                  <Box className="w-4 h-4" aria-hidden />
                  Cube Lab
                </Link>

                {user.wcaId && (
                  <Link
                    href={`/cuber/${user.wcaId}`}
                    onClick={closeMenu}
                    className={mobileLinkClass}
                  >
                    <User className="w-4 h-4" aria-hidden />
                    Public Profile
                  </Link>
                )}

                <Link href="/me" onClick={closeMenu} className={mobileLinkClass}>
                  <Settings className="w-4 h-4" aria-hidden />
                  Settings
                </Link>

                {accountEntry && (
                  <button
                    type="button"
                    disabled={offline}
                    onClick={() => {
                      closeMenu();
                      openFeedback(accountEntry.form.slug);
                    }}
                    className={`${mobileLinkClass} w-full text-left`}
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden />
                    {accountEntry.label}
                  </button>
                )}
              </div>

              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  signOut();
                  closeMenu();
                }}
                className="text-(--error)! border-(--error)/30! hover:bg-(--error)/10!"
                iconLeft={<LogOut className="w-4 h-4" />}
              >
                Sign out
              </Button>
            </div>
          ) : (
            <div className="mx-4">
              <Button
                fullWidth
                disabled={offline}
                onClick={() => {
                  handleWCASignIn();
                  closeMenu();
                }}
                iconLeft={
                  <Image
                    src="/wca_logo.png"
                    alt=""
                    width={20}
                    height={20}
                    className="w-5 h-5 object-contain"
                  />
                }
              >
                Sign in with WCA
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <header
      className={`sticky top-0 z-(--z-sticky) bg-(--surface) border-b border-(--border) backdrop-blur-sm transition-all duration-500 ease-in-out ${
        isVisible || mobileMenuOpen
          ? "translate-y-0 opacity-100"
          : "-translate-y-full opacity-0"
      }`}
    >
      <nav className="container-responsive">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link quiet href="/" className="flex items-center space-x-2 group">
            <Image
              src={logoSrc}
              alt="CubeDev Logo"
              width={32}
              height={32}
              className="w-8 h-8"
            />
            <span className="text-2xl font-bold text-(--text-primary) group-hover:opacity-80 transition-opacity font-statement">
              Cube<span className="text-(--primary)">Dev</span>
            </span>
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center space-x-6">
            {navItems.map((item) => (
              <Link
                key={item.name}
                href={item.href}
                aria-current={isActive(item.href) ? "page" : undefined}
                className={`text-base font-medium transition-all duration-200 font-button ${
                  isActive(item.href)
                    ? "text-(--primary) underline decoration-(--primary) underline-offset-4"
                    : "text-(--text-secondary) hover:text-(--primary) hover:underline decoration-(--primary) underline-offset-4"
                }`}
              >
                {item.name}
              </Link>
            ))}
            {headerEntry && (
              <button
                type="button"
                disabled={offline}
                onClick={() => openFeedback(headerEntry.form.slug)}
                className={navLinkClass(false)}
              >
                {headerEntry.label}
              </button>
            )}

            {/* User Authentication Section */}
            {user ? (
              <UserDropdown user={user} onSignOut={signOut} />
            ) : (
              /* WCA Sign In Button */
              <Button
                size="sm"
                disabled={offline}
                onClick={handleWCASignIn}
                iconLeft={
                  <Image
                    src="/wca_logo.png"
                    alt=""
                    width={16}
                    height={16}
                    className="w-4 h-4 object-contain"
                  />
                }
              >
                Sign in with WCA
              </Button>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="md:hidden">
            <IconButton
              ref={toggleRef}
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-panel"
              icon={mobileMenuOpen ? <X /> : <Menu />}
            />
          </div>
        </div>
      </nav>

      {mounted && mobileMenuOpen && createPortal(mobilePanel, document.body)}
    </header>
  );
}
