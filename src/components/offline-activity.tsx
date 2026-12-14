"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dismissOffline, offlineQueueEvent, readOfflineQueue, syncOffline } from "@/lib/offline-queue";

export function OfflineActivity({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [entries, setEntries] = useState<ReturnType<typeof readOfflineQueue>>([]);
  useEffect(() => {
    const controller = new AbortController();
    const update = () => setEntries(readOfflineQueue(accountId));
    const sync = () => {
      void syncOffline(accountId, controller.signal).then(() => {
        if (controller.signal.aborted) return;
        update();
        const now = readOfflineQueue(accountId).filter(entry => entry.result).length;
        if (now > synced) router.refresh();
        synced = now;
      });
    };
    let synced = readOfflineQueue(accountId).filter(entry => entry.result).length;
    const initial = window.setTimeout(() => { update(); sync(); }, 0);
    const timer = window.setInterval(sync, 20_000);
    window.addEventListener(offlineQueueEvent, update);
    window.addEventListener("storage", update);
    window.addEventListener("online", sync);
    return () => {
      controller.abort();
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener(offlineQueueEvent, update);
      window.removeEventListener("storage", update);
      window.removeEventListener("online", sync);
    };
  }, [accountId, router]);

  if (!entries.length) return null;
  return <details className="card" open={entries.some(entry => entry.error)}>
    <summary>Offline activity · {entries.filter(entry => !entry.result && !entry.error).length} pending sync</summary>
    <ul className="discount-lines">
      {entries.map(entry => <li key={entry.id}>
        <strong>{entry.label}</strong> · {new Date(entry.createdAt).toLocaleString("en-KE")}
        <p role="status">{entry.error ? "Needs review. " + entry.error : entry.result ? "Synced · " + entry.result : "Pending sync on this device"}</p>
        {entry.error && <details><summary>View saved submission</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(JSON.parse(entry.body), null, 2)}</pre></details>}
        {(entry.error || entry.result) && <button type="button" className="secondary" onClick={() => {
          if (!entry.error || window.confirm("Remove this local record after reconciling it?")) dismissOffline(accountId, entry.id);
        }}>{entry.error ? "Remove after review" : "Dismiss"}</button>}
      </li>)}
    </ul>
  </details>;
}
