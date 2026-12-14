"use client";

import { useSyncExternalStore } from "react";

function subscribe(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

export function ConnectionNotice() {
  const online = useOnline();
  return <div role="status">{!online && <p className="connection-notice">You’re offline. Stock may be out of date. Supported forms can save records for sync.</p>}</div>;
}
