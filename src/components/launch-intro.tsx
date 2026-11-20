"use client";

import { useEffect, useState } from "react";
import { SHOW_INTRO_AFTER_LOGIN_EVENT, SHOW_INTRO_AFTER_LOGIN_KEY } from "@/lib/launch-intro";

export function LaunchIntro() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let timeout: number | undefined;
    const startIntro = () => {
      try {
        window.sessionStorage.removeItem(SHOW_INTRO_AFTER_LOGIN_KEY);
      } catch {
        // Sign-in remains available if browser storage is disabled.
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      setVisible(true);
      if (timeout) window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setVisible(false), 4500);
    };

    let shouldShow = false;
    try {
      shouldShow = window.sessionStorage.getItem(SHOW_INTRO_AFTER_LOGIN_KEY) === "true";
    } catch {
      // Sign-in remains available if browser storage is disabled.
    }
    if (shouldShow) startIntro();
    window.addEventListener(SHOW_INTRO_AFTER_LOGIN_EVENT, startIntro);
    return () => {
      window.removeEventListener(SHOW_INTRO_AFTER_LOGIN_EVENT, startIntro);
      if (timeout) window.clearTimeout(timeout);
    };
  }, []);

  if (!visible) return null;

  return (
    <section className="launch-intro" role="status" aria-label="HUHI Energy is opening">
      <div className="launch-intro-content">
        <video
          className="launch-intro-video"
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={() => setVisible(false)}
          onError={() => setVisible(false)}
          aria-hidden="true"
        >
          <source src="/brand/huhi-intro.mp4" type="video/mp4" />
        </video>
        <div className="launch-intro-name">HUHI <span>ENERGY</span></div>
        <div className="launch-intro-caption">Sales · Payments · Stock</div>
      </div>
      <button type="button" className="launch-intro-skip" onClick={() => setVisible(false)}>
        Skip intro
      </button>
    </section>
  );
}
