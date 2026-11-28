"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertIcon, ArrowRightIcon, ShieldIcon } from "../components/icons";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
        callbackUrl: "/dashboard",
      });

      if (!result || result.error) {
        setError("Invalid email or password. Please try again.");
        setIsSubmitting(false);
        return;
      }

      // Navigate on the current origin rather than trusting a callback URL
      // that may point at a different host in local or LAN development.
      window.location.assign("/dashboard");
    } catch {
      setError("Unable to sign in right now. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 top-1/4 h-80 w-80 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="absolute -right-24 bottom-1/4 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <Link
          href="/"
          className="mx-auto flex w-fit items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-2.5 backdrop-blur-xl transition hover:border-white/20 hover:bg-white/[0.06]"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-indigo-500 via-indigo-500 to-emerald-400 text-xs font-bold text-white shadow-lg shadow-indigo-950/40">
            J
          </span>
          <span>
            <span className="block text-sm font-semibold tracking-tight text-white">
              Jewel Cafe OS
            </span>
            <span className="block text-[9px] font-medium uppercase tracking-[0.18em] text-slate-500">
              Location intelligence
            </span>
          </span>
        </Link>

        <form
          onSubmit={handleSubmit}
          className="mt-6 rounded-2xl border border-white/10 bg-[#050a17]/80 p-6 shadow-2xl shadow-black/50 backdrop-blur-xl sm:p-8"
        >
          <div className="mb-6">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
              <ShieldIcon className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Welcome back
            </h1>
            <p className="mt-1 text-sm leading-6 text-slate-400">
              Sign in to your outlet intelligence workspace.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-400/20 bg-rose-500/[0.07] p-3"
            >
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <p className="text-xs leading-5 text-rose-200">{error}</p>
            </div>
          )}

          <div className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">
                Email address
              </span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="staff@jewelcafe.com"
                className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">
                Password
              </span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3.5 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !email || !password}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Signing in...
              </>
            ) : (
              <>
                Sign in
                <ArrowRightIcon className="h-4 w-4" />
              </>
            )}
          </button>

          <p className="mt-5 text-center text-[10px] leading-4 text-slate-600">
            Protected workspace · Authorized staff only
          </p>
        </form>

        {/* <p className="mt-6 text-center text-[10px] leading-4 text-slate-600">
          Map data ©{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="text-slate-500 underline decoration-white/20 underline-offset-2 transition hover:text-slate-300"
          >
            OpenStreetMap
          </a>{" "}
          contributors
        </p> */}
      </div>
    </main>
  );
}
