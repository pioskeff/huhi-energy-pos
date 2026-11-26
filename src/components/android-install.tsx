"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Smartphone } from "lucide-react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

type InstallMode = "hidden" | "insecure" | "android";
const standaloneQuery = "(display-mode: standalone)";
const InstallContext = createContext<{ mode: InstallMode; canPrompt: boolean; install: () => Promise<void> } | null>(null);

function isAndroid() {
  const hints = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  return hints?.platform === "Android" || /Android/i.test(navigator.userAgent);
}

function installMode(): InstallMode {
  if (!isAndroid() || window.matchMedia(standaloneQuery).matches) return "hidden";
  return window.isSecureContext ? "android" : "insecure";
}

function subscribeToStandalone(notify: () => void) {
  const mode = window.matchMedia(standaloneQuery);
  mode.addEventListener("change", notify);
  return () => mode.removeEventListener("change", notify);
}

export function AndroidInstallProvider({ children }: { children: ReactNode }) {
  const mode = useSyncExternalStore(subscribeToStandalone, installMode, (): InstallMode => "hidden");
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (!isAndroid() || !window.isSecureContext) return;
    function deferPrompt(event: Event) {
      const installEvent = event as InstallPromptEvent;
      if (typeof installEvent.prompt !== "function") return;
      installEvent.preventDefault();
      setPrompt(installEvent);
    }
    function markInstalled() {
      setInstalled(true);
      setPrompt(null);
    }
    window.addEventListener("beforeinstallprompt", deferPrompt);
    window.addEventListener("appinstalled", markInstalled);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/android-sw.js").catch(() => {
        // The Chrome menu remains available when registration fails.
      });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", deferPrompt);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  async function install() {
    if (!prompt) return;
    setPrompt(null);
    try {
      await prompt.prompt();
    } catch {
      // The visible menu instructions provide a fallback.
    }
  }

  return <InstallContext.Provider value={{ mode: installed ? "hidden" : mode, canPrompt: Boolean(prompt), install }}>
    {children}
  </InstallContext.Provider>;
}

export function AndroidInstall() {
  const context = useContext(InstallContext);
  if (!context || context.mode === "hidden") return null;

  return <aside className="android-install" aria-label="Android installation">
    <Smartphone size={20} aria-hidden="true" />
    <div>
      <strong>HUHI POS on Android</strong>
      <p>{context.mode === "insecure"
        ? "Open the secure HTTPS link in Chrome to install HUHI POS."
        : <>In Chrome, open <strong>⋮</strong>, then choose <strong>Install and create shortcut</strong> and <strong>Install</strong>.</>}</p>
    </div>
    {context.mode === "android" && context.canPrompt &&
      <button type="button" className="secondary" onClick={() => void context.install()}>Install HUHI POS</button>}
  </aside>;
}
