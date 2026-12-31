import { useEffect, useRef, useState } from "react";
import { tr } from "./i18n.mjs";
import { tagline } from "./branding.mjs";
import { Brand } from "./password-recovery";
import styles from "./evening.module.css";

const limb = { fill: "none", stroke: "#58d6b4", strokeWidth: 15, strokeLinecap: "round", strokeLinejoin: "round" };
const ink = { fill: "none", stroke: "#12302f", strokeLinecap: "round", strokeLinejoin: "round" };

// Pulls its roof down while a password is typed, and lifts one side when the password is shown.
function Cottage({ pose, svg }) {
  return (
    <svg ref={svg} viewBox="20 30 370 350" className={styles.cottage} data-pose={pose} aria-hidden="true">
      <g className={styles.hop}>
        <path d="M158 330V356M242 330V356" {...limb} strokeWidth="16" />
        <path d="M126 372C126 352 170 346 170 372ZM230 372C230 346 274 352 274 372Z" fill="#8ff2d0" />
        <g data-show="calm happy sad">
          <path d="M94 256C62 262 44 250 38 224M306 256C330 262 344 250 350 234" {...limb} />
          <g transform="translate(352 216) rotate(18) scale(.95)" fill="none" stroke="#e2a33b" strokeWidth="11"
            strokeLinecap="round" strokeLinejoin="round">
            <circle r="17" /><path d="M0 20V66M0 64H15M0 48H12" />
          </g>
        </g>
        <path className={styles.wall} d="M92 168H308L312 306Q312 340 278 340H122Q88 340 88 306Z" fill="#ffebd3" />
        <g data-show="calm sad hide peek">
          {[148, 252].map(x => (
            <g key={x} transform={`translate(${x} 238)`}>
              <ellipse rx="25" ry="28" fill="#fff" stroke="#12302f" strokeWidth="5" />
              <g className={styles.pupil}>
                <ellipse rx="14" ry="16" fill="#12302f" /><circle cx="5" cy="-6" r="5" fill="#fff" />
              </g>
            </g>
          ))}
        </g>
        <path data-show="happy" d="M124 246Q148 214 172 246M228 246Q252 214 276 246" {...ink} strokeWidth="10" />
        <path data-show="sad" d="M118 208L164 196M282 208L236 196" {...ink} strokeWidth="8" />
        <g fill="#f29a86"><ellipse cx="114" cy="282" rx="14" ry="9" /><ellipse cx="286" cy="282" rx="14" ry="9" /></g>
        <g data-show="calm happy">
          <path d="M168 274Q200 284 232 274C232 302 218 316 200 316C182 316 168 302 168 274Z" fill="#12302f" />
          <path d="M182 306C188 296 212 296 218 306C212 314 206 316 200 316C194 316 188 314 182 306Z" fill="#f29a86" />
        </g>
        <ellipse data-show="hide peek" cx="200" cy="308" rx="10" ry="8" fill="#12302f" />
        <path data-show="sad" d="M178 308Q200 288 222 308" {...ink} strokeWidth="8" />
        <g className={styles.roof}>
          <rect x="262" y="66" width="38" height="80" rx="7" fill="#c9623c" />
          <rect x="255" y="58" width="52" height="19" rx="8" fill="#a84f22" />
          <path d="M84 190H316L309 206H91Z" fill="#ebcba6" />
          <path d="M176 60Q200 40 224 60L340 160Q356 178 340 190Q330 198 316 192H84Q70 198 60 190Q44 178 60 160Z" fill="#0b6b58" />
          <circle cx="200" cy="128" r="23" fill="#d9f5ea" />
          <path d="M200 107V149M179 128H221" fill="none" stroke="#0b6b58" strokeWidth="7" strokeLinecap="round" />
        </g>
        <g data-show="hide peek">
          <path d="M94 296C70 300 56 288 60 262" {...limb} /><circle cx="62" cy="258" r="13" fill="#58d6b4" />
        </g>
        <g data-show="hide">
          <path d="M306 296C330 300 344 288 340 262" {...limb} /><circle cx="338" cy="258" r="13" fill="#58d6b4" />
        </g>
        <g data-show="peek">
          <path d="M306 290C340 280 344 230 330 196" {...limb} /><circle cx="329" cy="190" r="13" fill="#58d6b4" />
        </g>
      </g>
    </svg>
  );
}

// Left edge, width and roof height of each house behind the form.
const houses = [[6, 138, 110], [156, 108, 70], [276, 158, 120], [446, 98, 50], [556, 148, 100],
  [716, 118, 65], [846, 158, 114], [1016, 108, 56], [1136, 138, 96]];

function Houses() {
  return (
    <svg viewBox="0 0 1280 200" preserveAspectRatio="xMidYMax slice" className={styles.houses} aria-hidden="true">
      {houses.map(([x, width, top]) => (
        <g key={x}>
          <path d={`M${x} ${top}l${width / 2} -44l${width / 2} 44V200H${x}Z`} fill="#1a4245" />
          {[0.31, 0.64].map(part => (
            <rect key={part} className={styles.window} x={x + width * part - 10} y={top + 24} width="20" height="24" rx="3" />
          ))}
        </g>
      ))}
    </svg>
  );
}

export default function Evening({ mood = "calm", home, children }) {
  const cottage = useRef(null);
  const field = useRef(null);
  const [watching, setWatching] = useState("");
  const [seen, setSeen] = useState(mood);
  const [reaction, setReaction] = useState(mood);
  // A new result shows until the person returns to the form.
  if (seen !== mood) {
    setSeen(mood);
    setReaction(mood);
  }
  const pose = reaction !== "calm" ? reaction : watching || "calm";

  function look(x, y) {
    const { left, top, width, height } = cottage.current.getBoundingClientRect();
    const dx = x - left - width * 0.49, dy = y - top - height * 0.6;
    const distance = Math.hypot(dx, dy) || 1, reach = Math.min(1, distance / (width * 0.5)) / distance;
    glance(dx * reach * 9, dy * reach * 10);
  }
  function glance(x, y) {
    cottage.current.style.setProperty("--look", `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`);
  }
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const touch = matchMedia("(hover: none)");
    const move = event => {
      if (!still.matches && !field.current) look(event.clientX, event.clientY);
    };
    const spots = [[-9, 2], [0, 0], [9, 3], [0, 8], [0, 0]];
    let next = 0;
    // Without a mouse, look around now and then.
    const timer = setInterval(() => {
      if (touch.matches && !still.matches && !field.current) glance(...spots[next++ % spots.length]);
    }, 1600);
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      clearInterval(timer);
    };
  }, []);

  // Read the focused field after the browser and React finish the change.
  function follow(event) {
    if (event.type === "input") setReaction("calm");
    requestAnimationFrame(() => {
      if (!cottage.current) return;
      let input = document.activeElement;
      // The show or hide button belongs to its password.
      const shown = input?.getAttribute("aria-controls");
      if (shown) input = document.getElementById(shown);
      const text = input?.matches("input") ? input : null;
      const password = text && text.autocomplete.endsWith("password");
      field.current = text;
      setWatching(password ? (text.type === "password" ? "hide" : "peek") : "");
      if (!text || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const { left, top, width, height } = text.getBoundingClientRect();
      look(left + Math.min(width - 12, 14 + text.value.length * 8), top + height / 2);
    });
  }

  return (
    <div className={styles.page} data-mood={reaction}>
      <div className={styles.moon} />
      <Houses />
      <header className={styles.bar}>
        <button onClick={home} aria-label={tr("Home page")}><Brand /></button>
      </header>
      <div className={styles.scene}>
        <div className={styles.greeting}>
          <p className="tagline">{tr(tagline)}</p>
          <Cottage pose={pose} svg={cottage} />
        </div>
        <main className={"auth " + styles.card} onFocus={follow} onBlur={follow} onInput={follow} onClick={follow}>
          {children}
        </main>
      </div>
    </div>
  );
}
