"use client";

import { useEffect } from "react";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      process.env["NODE_ENV"] === "production"
    ) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        // Offline shell registration is best-effort.
      });
    }
  }, []);

  return null;
}
