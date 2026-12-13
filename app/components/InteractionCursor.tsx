"use client";

import { useEffect } from "react";

/**
 * Gives every button an immediate progress cursor on click. Buttons that
 * disable themselves while working (the AI, save, and delete actions) keep the
 * wait cursor for the full operation through the CSS rules in globals.css.
 */
export default function InteractionCursor() {
  useEffect(() => {
    let clearTimer: number | undefined;

    const clear = () => {
      document.documentElement.classList.remove("button-busy");
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target =
        event.target instanceof Element
          ? event.target.closest("button, [role='button']")
          : null;

      if (
        !target ||
        target.hasAttribute("disabled") ||
        target.getAttribute("aria-disabled") === "true"
      ) {
        return;
      }

      document.documentElement.classList.add("button-busy");

      if (clearTimer) window.clearTimeout(clearTimer);
      clearTimer = window.setTimeout(clear, 500);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      if (clearTimer) window.clearTimeout(clearTimer);
      clear();
    };
  }, []);

  return null;
}
