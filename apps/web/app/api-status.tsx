"use client";

import { useEffect, useState } from "react";

import { apiBaseUrl } from "./public-data";

const messages = {
  checking: "Checking API connection…",
  reachable: "API is reachable.",
  unreachable: "Could not reach the API.",
};

export function ApiStatus() {
  const [status, setStatus] = useState<keyof typeof messages>("checking");

  useEffect(() => {
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 5000);
    let active = true;

    async function checkHealth() {
      try {
        const response = await fetch(`${apiBaseUrl}/health`, {
          cache: "no-store",
          signal: request.signal,
        });

        if (!response.ok || (await response.json()).status !== "ok") {
          throw new Error("Health check failed");
        }

        if (active) setStatus("reachable");
      } catch {
        if (active) setStatus("unreachable");
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void checkHealth();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
    };
  }, []);

  return <p className="api-status" role="status" data-state={status}>{messages[status]}</p>;
}
