"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import {
  Search,
  Users,
  Globe,
  MapPin,
  ExternalLink,
  User,
} from "lucide-react";
import { SearchInput } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { PaginationFooter } from "@/components/ui/Pagination";
import { LoadingState } from "@/components/ui/Spinner";

const USERS_PER_PAGE = 12;

export default function CuberDirectory() {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const { user } = useUser();
  const search = searchTerm.trim();

  // Totals come from the server over the whole matching listing, never from
  // the page on screen.
  const directoryPage = useQuery(api.users.getAllUsers, {
    limit: USERS_PER_PAGE,
    page: currentPage,
    search: search || undefined,
  });

  const isLoading = directoryPage === undefined;
  const paginatedUsers = (directoryPage?.users ?? []).flatMap((entry) =>
    entry ? [entry] : [],
  );
  const total = directoryPage?.total ?? 0;
  const totalPages = directoryPage?.totalPages ?? 1;
  // Paging from the footer scrolls back up to the top of the grid.
  const gridRef = useRef<HTMLDivElement>(null);

  // The listing can shrink under us (a search, a profile hidden); the server
  // already clamps the page it returns, so follow it.
  useEffect(() => {
    if (directoryPage && directoryPage.page !== currentPage) {
      setCurrentPage(directoryPage.page);
    }
  }, [directoryPage, currentPage]);

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setCurrentPage(1);
  };

  // Avatar component for consistent circular display
  const UserAvatar = ({
    user,
    size = 48,
    className = "",
  }: {
    user: { name: string; avatar?: string };
    size?: number;
    className?: string;
  }) => {
    const [imageError, setImageError] = useState(false);

    if (user.avatar && !imageError) {
      return (
        <div
          className={`relative rounded-full overflow-hidden border-2 border-(--border) shrink-0 ${className}`}
          style={{ width: size, height: size }}
        >
          <Image
            src={user.avatar}
            alt={`${user.name}'s avatar`}
            fill
            className="object-cover"
            onError={() => setImageError(true)}
          />
        </div>
      );
    }

    return (
      <div
        className={`rounded-full flex items-center justify-center bg-(--primary)/10 border-2 border-(--border) shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        {user.avatar && imageError ? (
          <User className="w-1/2 h-1/2 text-(--primary)" />
        ) : (
          <span
            className="font-bold text-(--primary)"
            style={{ fontSize: size * 0.4 }}
          >
            {user.name.charAt(0)}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-(--background)">
      <div className="container-responsive py-8">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-3 mb-4">
            <h1 className="text-3xl md:text-5xl font-bold text-(--text-primary) font-statement">
              Cubers <span className="text-(--primary)">Directory</span>
            </h1>
          </div>
          <p className="text-(--text-secondary) md:text-2xl max-w-2xl mx-auto font-inter">
            Connect with the CubeDev community. Browse profiles and statistics
            of registered members.
          </p>
        </div>

        {/* Search */}
        <div className="timer-card mb-8">
          <SearchInput
            size="lg"
            placeholder="Search by name, WCA ID, CubeDev ID, or country…"
            aria-label="Search cubers"
            value={searchTerm}
            onChange={handleSearchChange}
          />
        </div>

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="timer-card text-center">
            <Users className="w-8 h-8 text-(--primary) mx-auto mb-3" />
            <div className="text-2xl font-bold text-(--text-primary) font-mono">
              {isLoading ? "…" : total}
            </div>
            <div className="text-(--text-secondary) font-inter">
              {search ? "Matching Cubers" : "Cubers"}
            </div>
          </div>

          <div className="timer-card text-center">
            <Globe className="w-8 h-8 text-(--primary) mx-auto mb-3" />
            <div className="text-2xl font-bold text-(--text-primary) font-mono">
              {isLoading ? "…" : directoryPage.countries}
            </div>
            <div className="text-(--text-secondary) font-inter">Countries</div>
          </div>
        </div>

        {/* User Grid */}
        <div
          ref={gridRef}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 scroll-mt-24"
        >
          {paginatedUsers.length > 0 ? (
            paginatedUsers.map((user) => (
              <Link
                key={user._id}
                href={`/cuber/${user.wcaId}`}
                className="timer-card hover:border-(--primary) transition-all duration-200 group"
              >
                <div className="flex items-center gap-4 mb-4">
                  <UserAvatar
                    user={user}
                    size={48}
                    className="group-hover:border-(--primary) transition-colors"
                  />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-(--text-primary) font-statement group-hover:text-(--primary) transition-colors truncate">
                      {user.name}
                    </h3>
                    <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
                      <span className="font-mono">{user.wcaId}</span>
                      <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
                    <MapPin className="w-4 h-4" />
                    <span className="font-inter">{user.countryIso2}</span>
                  </div>

                  <div className="text-xs text-(--text-muted) font-inter">
                    Joined {new Date(user.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </Link>
            ))
          ) : isLoading ? (
            <div className="col-span-full timer-card">
              <LoadingState label="Loading cubers…" />
            </div>
          ) : (
            <div className="col-span-full timer-card">
              <EmptyState
                icon={search ? <Search /> : <Users />}
                title="No cubers found"
                description={
                  search
                    ? "Try adjusting your search terms or browse all cubers."
                    : "No public profiles yet."
                }
              />
            </div>
          )}
        </div>

        {/* Server-paged: page, total and totalPages all come from Convex. */}
        {paginatedUsers.length > 0 && (
          <PaginationFooter
            page={directoryPage?.page ?? currentPage}
            totalPages={totalPages}
            total={total}
            pageSize={USERS_PER_PAGE}
            itemLabel={`${total === 1 ? "cuber" : "cubers"}${search ? ` matching "${search}"` : ""}`}
            onChange={setCurrentPage}
            scrollTargetRef={gridRef}
          />
        )}

        {/* Call to Action for Non-Users */}
        {!user && (
          <div className="timer-card mt-8 text-center">
            <h3 className="text-xl font-bold text-(--text-primary) mb-4 font-statement">
              Join the <span className="text-(--primary)">Community</span>
            </h3>
            <p className="text-(--text-secondary) mb-6 font-inter">
              Connect your WCA account to appear in the directory and showcase
              your cubing achievements.
            </p>
            <Link href="/" className="btn-primary font-button">
              Get Started with CubeDev
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}