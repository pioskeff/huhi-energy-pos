"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function DayStatus({ initialReference, previousDay }: { initialReference: string | null; previousDay: boolean }) {
  const router = useRouter();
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
          if (nextReference !== initialReference || Boolean(day && !day.isToday) !== previousDay) router.refresh();
        }
      } catch {
        // A temporary disconnect leaves the last known day status visible.
      }
    }
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [initialReference, router, previousDay]);
  return <div className="session-strip"><Link className="table-link" href="/operations">{previousDay ? "Previous day still open. Close it and start today to record new sales." : initialReference ? `Day open · ${initialReference}` : "Waiting for the manager to open the day"}</Link></div>;
}
