"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function DayStatus({ initialReference }: { initialReference: string | null }) {
  const [reference, setReference] = useState(initialReference);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/operations", { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const { day } = await response.json();
          if (!controller.signal.aborted) setReference(day?.referenceNo ?? null);
        }
      } catch {
        // A temporary disconnect leaves the last known day status visible.
      }
    }
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  return <div className="session-strip"><Link className="table-link" href="/operations">{reference ? `Day open · ${reference}` : "No day open · Daily operations"}</Link></div>;
}
