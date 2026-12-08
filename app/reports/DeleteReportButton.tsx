"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TrashIcon } from "../components/icons";

export default function DeleteReportButton({
  reportId,
}: {
  reportId: number;
}) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState("");

  async function handleDelete() {
    if (isDeleting) return;
    if (!window.confirm("Delete this saved report? This cannot be undone.")) {
      return;
    }

    setIsDeleting(true);
    setError("");

    try {
      const response = await fetch(`/api/reports/${reportId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const message =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Failed to delete the report.";
        throw new Error(message);
      }

      router.refresh();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Failed to delete the report.",
      );
      setIsDeleting(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleDelete}
        disabled={isDeleting}
        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/20 bg-rose-500/[0.06] px-2.5 py-1.5 text-[10px] font-semibold text-rose-300 transition hover:bg-rose-500/10 disabled:cursor-wait disabled:opacity-60"
      >
        <TrashIcon className="h-3.5 w-3.5" />
        {isDeleting ? "Deleting..." : "Delete"}
      </button>
      {error ? (
        <p className="max-w-[180px] text-right text-[10px] text-rose-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
