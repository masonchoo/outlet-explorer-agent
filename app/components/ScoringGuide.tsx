"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertIcon, CloseIcon, InfoIcon, SparklesIcon } from "./icons";

const BANDS = [
  {
    range: "80–100",
    label: "Strong",
    tone: "border-emerald-400/25 bg-emerald-400/[0.07]",
    badge: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
    description:
      "Strong market activity, a clear fit for gold, jewellery, watch, and branded-bag sellers, convenient access or anchor draw, and rent that is reasonable versus the estimated local range.",
  },
  {
    range: "65–79",
    label: "Secondary",
    tone: "border-amber-400/25 bg-amber-400/[0.07]",
    badge: "border-amber-400/25 bg-amber-400/10 text-amber-300",
    description:
      "Solid secondary potential, or moderate competition and rent trade-offs that need on-site validation before committing.",
  },
  {
    range: "Below 65",
    label: "Weak",
    tone: "border-white/10 bg-white/[0.03]",
    badge: "border-white/10 bg-white/[0.04] text-slate-300",
    description:
      "Weak shopper or item fit, heavy competition, or rent that looks high relative to the local market.",
  },
];

export default function ScoringGuide() {
  const [isOpen, setIsOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label="How scores work"
        title="How scores work"
        className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-indigo-400/30 hover:bg-indigo-500/10 hover:text-indigo-200 sm:px-3"
      >
        <InfoIcon className="h-4 w-4 shrink-0 text-indigo-300" />
        <span className="hidden sm:inline">How scores work</span>
      </button>

      {isOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-md sm:p-6"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setIsOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="scoring-guide-title"
              className="animate-fade-in relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#050a17]/95 shadow-2xl shadow-black/60"
            >
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] p-5 pr-14 sm:p-6 sm:pr-16">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-300">
                    <SparklesIcon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-300/80">
                      Scoring methodology
                    </p>
                    <h2
                      id="scoring-guide-title"
                      className="mt-0.5 text-xl font-semibold tracking-tight text-white"
                    >
                      How scores work
                    </h2>
                  </div>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close scoring guide"
                  className="absolute right-4 top-4 rounded-lg border border-transparent p-1.5 text-slate-500 transition hover:border-white/10 hover:bg-white/[0.06] hover:text-slate-200"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="custom-scrollbar overflow-y-auto p-5 sm:p-6">
                <p className="text-sm leading-6 text-slate-300">
                  Every location is scored from 0–100 for a Jewel Cafe outlet
                  buying pre-owned gold, jewellery, luxury watches, and designer
                  bags. The same bands apply to the overall site score and to
                  each nearby growth area.
                </p>

                <div className="mt-5 space-y-2.5">
                  {BANDS.map((band) => (
                    <div
                      key={band.label}
                      className={`rounded-xl border p-3.5 ${band.tone}`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${band.badge}`}
                        >
                          {band.range} · {band.label}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-slate-300">
                        {band.description}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-300/80">
                    What informs the score
                  </p>
                  <ul className="mt-2 grid gap-1.5 text-xs leading-5 text-slate-400 sm:grid-cols-2">
                    <li>• Shopper and item fit for gold, jewellery, watches, and branded bags</li>
                    <li>• Anchor draw, access, and surrounding retail activity</li>
                    <li>• Nearby pawn, gold, watch, and branded-resale competition</li>
                    <li>• Visitor volume and the rent-to-market comparison</li>
                  </ul>
                </div>

                <div className="mt-5 rounded-xl border border-amber-400/25 bg-amber-400/10 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <p className="text-sm font-semibold text-amber-100">
                        AI estimate — verify on site or with leasing
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-300">
                        Any rent comparison, estimated market rent range, or
                        missing visitor-volume or rent figure is an AI estimate.
                        It is not a valuation, a guaranteed market quote, or a
                        substitute for due diligence. Confirm actual visitor
                        counts on site and verify the rent with the landlord or
                        leasing agent before committing.
                      </p>
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-[10px] leading-4 text-slate-600">
                  Scores are decision support only. They combine the inputs you
                  provide with AI judgement and OpenStreetMap context; local
                  conditions can change.
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
