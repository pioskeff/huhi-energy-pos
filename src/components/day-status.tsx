"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function DayStatus({ initialReference, worker }: { initialReference: string | null; worker: boolean }) {
  const router = useRouter();
  const [reference, setReference] = useState(initialReference);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/operations", { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const { day } = await response.json();
          if (controller.signal.aborted) return;
          const nextReference = day?.referenceNo ?? null;
          setReference(nextReference);
          if (worker && nextReference !== initialReference) router.refresh();
        }
      } catch {
        // A temporary disconnect leaves the last known day status visible.
      }
    }
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [initialReference, router, worker]);
  return <div className="session-strip"><Link className="table-link" href="/operations">{reference ? `Day open · ${reference}` : worker ? "Waiting for the manager to open the day" : "No day open · Daily operations"}</Link></div>;
}
