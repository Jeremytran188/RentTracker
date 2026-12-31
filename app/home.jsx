import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { tr } from "./i18n.mjs";
import { LanguageSelector } from "./language";
import { Brand } from "./password-recovery";
import styles from "./home.module.css";

function Street() {
  const canvas = useRef(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The still picture is the whole scene for people who prefer less motion or data.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData) return;
    const phone = matchMedia("(max-width: 700px)");
    const element = canvas.current;
    let stopped = false, scene;
    async function start() {
      try {
        const { mountStreet } = await import("./cottage-street.mjs");
        if (stopped) return;
        scene = mountStreet(element, { compact: phone.matches });
        setReady(true);
      } catch { /* The still picture stays when 3D is unavailable. */ }
    }
    const lost = () => setReady(false);
    element.addEventListener("webglcontextlost", lost);
    // Building the cottages briefly occupies the browser, so the page appears first.
    const idle = window.requestIdleCallback
      ? requestIdleCallback(start, { timeout: 2000 }) : setTimeout(start, 300);
    return () => {
      stopped = true;
      element.removeEventListener("webglcontextlost", lost);
      if (window.cancelIdleCallback) cancelIdleCallback(idle); else clearTimeout(idle);
      scene?.destroy();
    };
  }, []);
  return (
    <div className={styles.street} data-ready={ready} aria-hidden="true">
      <picture>
        <source media="(max-width: 700px)" srcSet="/street-phone.webp" />
        <img src="/street.webp" alt="" fetchPriority="high" />
      </picture>
      <canvas ref={canvas} />
    </div>
  );
}

function Video({ close }) {
  const dialog = useRef(null);
  const video = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    // The click that opened this allows sound. If a browser still refuses, the play button remains.
    video.current.play().catch(() => {});
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} closedby="any" className={styles.video} aria-labelledby="video-title"
      onCancel={event => {
        event.preventDefault();
        close();
      }}>
      <header>
        <h2 id="video-title">{tr("See how RentTracker works")}</h2>
        <button className="icon" aria-label={tr("Close")} onClick={close}><X size={20} /></button>
      </header>
      <video ref={video} controls playsInline preload="metadata" width="1280" height="720"
        poster="/renttracker-demo.webp" src="/renttracker-demo.mp4" />
    </dialog>
  );
}

export default function Home({ signIn, tryDemo }) {
  const [video, setVideo] = useState(false);
  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <Brand />
        <div>
          <LanguageSelector />
          <button onClick={signIn}>{tr("Sign in")}</button>
        </div>
      </header>
      <main className={styles.main}>
        <h1>{tr("All your properties, all in one place.")}</h1>
        <p>{tr("Keep up with rent, bills and income, wherever they are, whatever the currency.")}</p>
        <div className={styles.actions}>
          <button className="primary" onClick={tryDemo}>{tr("Try the demo")}</button>
          <button onClick={() => setVideo(true)}>{tr("Watch the video")}</button>
        </div>
        <Street />
      </main>
      {video && <Video close={() => setVideo(false)} />}
    </div>
  );
}
