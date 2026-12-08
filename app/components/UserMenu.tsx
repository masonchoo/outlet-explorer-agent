"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BookmarkIcon,
  ChevronDownIcon,
  LogoutIcon,
  MoonIcon,
  ShieldIcon,
  SunIcon,
} from "./icons";
import { useTheme } from "./ThemeProvider";

type UserMenuProps = {
  email?: string | null;
  name?: string | null;
};

function getDisplayName(name: string | null | undefined, email: string | null | undefined) {
  const trimmedName = name?.trim();
  if (trimmedName) return trimmedName;

  const emailPrefix = email?.split("@")[0]?.trim();
  return emailPrefix || "Admin";
}

function getInitials(displayName: string) {
  return (
    displayName
      .split(/[\s._-]+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "A"
  );
}

export default function UserMenu({ email, name }: UserMenuProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { theme, toggleTheme } = useTheme();

  const displayName = getDisplayName(name, email);
  const initials = getInitials(displayName);
  const emailLabel = email?.trim() || "Signed-in staff account";

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  async function handleSignOut() {
    setIsSigningOut(true);

    try {
      await signOut({ redirect: false, callbackUrl: "/login" });
      // Stay on the current origin so logout also works when the app is
      // opened through a LAN IP rather than the NEXTAUTH_URL host.
      router.push("/login");
    } catch {
      setIsSigningOut(false);
    }
  }

  return (
    <div ref={containerRef} className="relative z-50">
      <button
        type="button"
        onClick={() => setIsOpen((current) => !current)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Open account menu"
        className={`group flex items-center gap-3 rounded-2xl border px-2 py-1.5 transition-all sm:pl-2.5 sm:pr-3 ${
          isOpen
            ? "border-indigo-400/30 bg-indigo-500/10 shadow-lg shadow-indigo-950/30"
            : "border-white/10 bg-white/[0.04] hover:border-white/20 hover:bg-white/[0.07]"
        }`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-xs font-bold tracking-wide text-white shadow-md shadow-indigo-950/40">
          {initials}
        </span>

        <span className="hidden min-w-0 flex-col items-start sm:flex">
          <span className="max-w-[11rem] truncate text-sm font-semibold leading-5 text-slate-100">
            {displayName}
          </span>
          <span className="max-w-[11rem] truncate text-[11px] leading-4 text-slate-500">
            {emailLabel}
          </span>
        </span>

        <ChevronDownIcon
          className={`hidden h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 sm:block ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Account menu"
          className="animate-menu-in absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-white/10 bg-[#050a17]/95 shadow-2xl shadow-black/60 backdrop-blur-xl"
        >
          <div className="border-b border-white/[0.08] px-4 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-sm font-bold text-white">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {displayName}
                </p>
                <p className="truncate text-xs text-slate-500">{emailLabel}</p>
              </div>
            </div>

            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
              <ShieldIcon className="h-3 w-3" />
              Staff access
            </div>
          </div>

          <div className="p-1.5">
            <Link
              href="/reports"
              role="menuitem"
              onClick={() => setIsOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.06]"
            >
              <BookmarkIcon className="h-4 w-4 shrink-0 text-indigo-300" />
              Saved reports
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={toggleTheme}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.06]"
            >
              {theme === "dark" ? (
                <SunIcon className="h-4 w-4 shrink-0 text-amber-300" />
              ) : (
                <MoonIcon className="h-4 w-4 shrink-0 text-indigo-300" />
              )}
              {theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            </button>

            <div className="my-1 border-t border-white/[0.08]" />

            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-rose-300 transition-colors hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-wait disabled:opacity-60"
            >
              {isSigningOut ? (
                <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-rose-300/30 border-t-rose-300" />
              ) : (
                <LogoutIcon className="h-4 w-4 shrink-0" />
              )}
              {isSigningOut ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
