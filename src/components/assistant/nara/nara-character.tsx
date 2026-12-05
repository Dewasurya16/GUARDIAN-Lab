"use client";

import React, { useEffect, useRef } from "react";
import type { NaraPose } from "./pose";
import { smoothLevel } from "./voice-level";

/**
 * Nara as a chibi character: a teenage cybersecurity expert in a uniform styled on the Kejaksaan RI daily uniform
 * (PDH, PERJA 2/2018 lampiran I: coklat tua, gold shoulder boards, green sleeve emblem, black name plate, black cap
 * with gold piping). The badge is a generic gold shield, not the official Adhyaksa emblem.
 *
 * Moves with sound: `level()` (0–1, the user's voice while listening, Nara's own while talking) is read every frame
 * and drives the bounce, head tilt, mouth and sound waves through the CSS variable --lvl. Decorative (aria-hidden):
 * the panel already says what the assistant is doing. Animations stop under prefers-reduced-motion.
 */
export function NaraCharacter({ pose, talking, level, className = "" }: { pose: NaraPose; talking: boolean; level?: () => number; className?: string }) {
  const root = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !level) return;
    let value = 0, frame = 0;
    const tick = () => {
      value = smoothLevel(value, Math.min(1, Math.max(0, level() || 0)));
      el.style.setProperty("--lvl", value < 0.005 ? "0" : value.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); el.style.setProperty("--lvl", "0"); };
  }, [level]);

  const face = FACE[pose];
  const [left, right] = ARMS[pose];
  return <svg ref={root} viewBox="0 0 140 180" aria-hidden="true" focusable="false" data-pose={pose} className={`nara ${className}`}>
    <style>{CSS}</style>
    <ellipse cx="70" cy="173" rx="28" ry="4" fill="#000" opacity="0.22" />
    {pose === "scan" ? <HoloShield /> : null}
    <g className={pose === "bye" ? "nara-bow" : undefined}>
      <g className="nara-body">
        {/* back hair (bob) */}
        <g className="nara-head"><path d="M31 62 Q28 26 70 21 Q112 26 109 62 L111 90 Q103 97 95 91 L93 72 L47 72 L45 91 Q37 97 29 90 Z" fill={C.hair} /></g>
        {/* legs, shoes, skirt */}
        <rect x="58" y="157" width="7" height="10" rx="2" fill={C.skin} /><rect x="75" y="157" width="7" height="10" rx="2" fill={C.skin} />
        <ellipse cx="61" cy="169" rx="6.2" ry="3.4" fill="#111" /><ellipse cx="79" cy="169" rx="6.2" ry="3.4" fill="#111" />
        <path d="M50 139 L90 139 L93 160 Q70 163.5 47 160 Z" fill={C.skirt} />
        <path d="M70 140 L70 161" stroke={C.seam} strokeWidth="0.7" />
        {/* jacket (PDH coklat tua) */}
        <rect x="65" y="88" width="10" height="12" fill={C.skinShade} />
        <path d="M47 105 Q49 98 60 96.5 L70 101 L80 96.5 Q91 98 93 105 L94.5 142 Q70 147.5 45.5 142 Z" fill={C.uniform} />
        <path d="M60 96 L70 102 L66 111 L56.5 101 Z" fill={C.uniformDark} /><path d="M80 96 L70 102 L74 111 L83.5 101 Z" fill={C.uniformDark} />
        <path d="M70 102 L70 145" stroke={C.seam} strokeWidth="0.8" />
        {[114, 124, 134].map(y => <circle key={y} cx="70" cy={y} r="1.4" fill={C.gold} />)}
        <path d="M53 118 L64 118 M76 118 L87 118" stroke={C.seam} strokeWidth="0.7" />
        {/* name plate */}
        <rect x="51.5" y="106.5" width="15" height="4.4" rx="0.7" fill="#111" />
        <text x="59" y="109.9" fontSize="3.2" fontWeight="700" fontFamily="Arial, sans-serif" textAnchor="middle" fill="#fff" letterSpacing="0.3">NARA</text>
        {/* ribbon bar and generic gold badge (scales + shield) */}
        <rect x="78.5" y="104.5" width="9" height="2.2" rx="0.4" fill="#4f46e5" stroke={C.gold} strokeWidth="0.35" />
        <path d="M79.5 108 L86.5 108 L86.5 112 Q86.5 116 83 117.5 Q79.5 116 79.5 112 Z" fill={C.gold} stroke={C.goldDark} strokeWidth="0.5" />
        {/* scales of justice: beam, two pans, post and base */}
        <g stroke={C.uniform} strokeWidth="0.5" fill="none" strokeLinecap="round">
          <path d="M80.7 110 L85.3 110 M83 109.2 L83 114.6 M81.8 114.8 L84.2 114.8" />
          <path d="M80.1 110.4 Q80.8 112.6 81.5 110.4 M84.5 110.4 Q85.2 112.6 85.9 110.4" />
        </g>
        <circle cx="83" cy="121.5" r="1.6" fill="#0f172a" stroke={C.teal} strokeWidth="0.6" />
        {/* shoulder boards */}
        <path d="M47.5 102.5 L58 99 L59.5 103.2 L49 106.8 Z" fill={C.board} /><path d="M92.5 102.5 L82 99 L80.5 103.2 L91 106.8 Z" fill={C.board} />
        <circle cx="52" cy="103.6" r="0.9" fill={C.goldDark} /><circle cx="55" cy="102.6" r="0.9" fill={C.goldDark} />
        <circle cx="88" cy="103.6" r="0.9" fill={C.goldDark} /><circle cx="85" cy="102.6" r="0.9" fill={C.goldDark} />

        <g className="nara-head">
          <ellipse cx="70" cy="62" rx="33" ry="31" fill={C.skin} />
          <ellipse cx="48" cy="75" rx="5" ry="2.6" fill="#f59e9e" opacity="0.55" /><ellipse cx="92" cy="75" rx="5" ry="2.6" fill="#f59e9e" opacity="0.55" />
          <Eyes kind={face.eyes} look={face.look} />
          {/* bangs and side locks */}
          <path d="M37 58 Q36 29 70 25.5 Q104 29 103 58 Q98 45 92 50 Q88 39 80 46 Q74 35 66 46 Q58 37 52 50 Q46 42 37 58 Z" fill={C.hair} />
          <path d="M37 52 Q31 72 38 91 Q42 80 41 60 Z M103 52 Q109 72 102 91 Q98 80 99 60 Z" fill={C.hair} />
          <path d="M52 33 Q62 28 72 29" stroke={C.hairShine} strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <Brows kind={face.brows} />
          {talking ? <g className="nara-mouth-talk"><ellipse cx="70" cy="81" rx="4.2" ry="3.6" fill={C.mouth} /><ellipse cx="70" cy="83" rx="2.5" ry="1.3" fill="#e98a8a" /></g> : <Mouth kind={face.mouth} />}
          {/* black cap (pet) with gold piping and a small generic emblem */}
          <path d="M37.5 35 Q43 16 72 13.5 Q99 13.5 105 31 Q90 26 72 28 Q52 29 37.5 35 Z" fill={C.cap} />
          <path d="M37.5 35 Q52 29 72 28 Q90 26 105 31" stroke={C.gold} strokeWidth="1.6" fill="none" />
          <path d="M60 15.5 Q74 20 92 17" stroke="#2c2934" strokeWidth="1" fill="none" />
          <circle cx="54" cy="25" r="3.3" fill={C.gold} stroke={C.goldDark} strokeWidth="0.5" /><circle cx="54" cy="25" r="1.3" fill={C.cap} />
          {/* headset: ear cup, status light, microphone */}
          <path d="M104 56 Q107 41 101 32" stroke="#1f2937" strokeWidth="2.6" fill="none" />
          <rect x="99.5" y="55.5" width="9.5" height="15.5" rx="4.2" fill="#1f2937" stroke={C.teal} strokeWidth="1.2" />
          <circle className="nara-led" cx="104.2" cy="59.5" r="1.4" fill={C.teal} />
          <path d="M102.5 70 Q99 84 85 85" stroke="#374151" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <circle cx="84" cy="85" r="2" fill={C.teal} />
        </g>

        {pose === "type" ? <Tablet /> : null}
        <Arm side="left" angle={left.angle} motion={left.motion} finger={pose === "point"} />
        <Arm side="right" angle={right.angle} motion={right.motion} />
        {pose === "scan" ? <Magnifier /> : null}
      </g>
    </g>
    <Effects pose={pose} />
  </svg>;
}

const C = {
  skin: "#f2c6a0", skinShade: "#e3ab85", hair: "#2b2230", hairShine: "#4d3d57", uniform: "#5b3a2e", uniformDark: "#4a2d22", skirt: "#53352a",
  seam: "#3a2219", gold: "#d6a93b", goldDark: "#a8802a", board: "#b38f32", green: "#2f8f4e", cap: "#17151c", teal: "#2dd4bf", mouth: "#8a3b3b",
};

type Motion = "wave" | "sway" | "tap" | "tap-late" | undefined;
const arm = (angle: number, motion?: Motion) => ({ angle, motion });
const REST: [ReturnType<typeof arm>, ReturnType<typeof arm>] = [arm(14), arm(-14)];
/** Arm angles in degrees from hanging down (viewer's left arm, viewer's right arm). */
const ARMS: Record<NaraPose, [ReturnType<typeof arm>, ReturnType<typeof arm>]> = {
  idle: REST,
  greet: [arm(150, "wave"), arm(-14)],
  bye: [arm(150, "wave"), arm(-14)],
  listen: [arm(160), arm(-14)], // hand cupped by the cheek
  think: [arm(14), arm(125)], // hand under the chin
  talk: [arm(30, "sway"), arm(-14)],
  point: [arm(92), arm(-14)], // points left, at the page
  type: [arm(-30, "tap"), arm(30, "tap-late")], // both hands on the tablet
  scan: [arm(14), arm(-150)], // holds the magnifier up
  ask: [arm(50), arm(-14)], // palm up
  happy: [arm(172), arm(-172)],
  sorry: [arm(168), arm(-14)], // hand behind the head
};

const SHOULDER = { left: [51, 104], right: [89, 104] } as const;
function Arm({ side, angle, motion, finger }: { side: "left" | "right"; angle: number; motion?: Motion; finger?: boolean }) {
  const [x, y] = SHOULDER[side];
  const motionClass = motion === "tap-late" ? "nara-arm-tap nara-late" : motion ? `nara-arm-${motion}` : undefined;
  return <g transform={`rotate(${angle} ${x} ${y})`}>
    <g className={motionClass} style={{ transformOrigin: `${x}px ${y}px` }}>
      <rect x={x - 4.6} y={y - 2} width="9.2" height="24" rx="4.6" fill={C.uniform} />
      <path d={`M${x - 2.6} ${y + 3} L${x + 2.6} ${y + 3} L${x + 2.6} ${y + 7} Q${x} ${y + 9.5} ${x - 2.6} ${y + 7} Z`} fill={C.green} stroke={C.gold} strokeWidth="0.5" />
      <rect x={x - 4.6} y={y + 18} width="9.2" height="3" fill={C.uniformDark} />
      {finger ? <rect x={x - 1.2} y={y + 27} width="2.4" height="6.5" rx="1.2" fill={C.skin} /> : null}
      <circle cx={x} cy={y + 25} r="4.6" fill={C.skin} />
    </g>
  </g>;
}

type EyeKind = "open" | "happy" | "squeeze";
const LOOK: Record<string, [number, number]> = { none: [0, 0], up: [1.5, -2], left: [-2, 0], down: [0, 2], side: [-1, 0], focus: [1.5, -1] };
function Eyes({ kind, look }: { kind: EyeKind; look: keyof typeof LOOK }) {
  if (kind === "happy") return <g stroke="#3a2418" strokeWidth="2.2" fill="none" strokeLinecap="round"><path d="M50.5 65 Q56 58 61.5 65" /><path d="M78.5 65 Q84 58 89.5 65" /></g>;
  if (kind === "squeeze") return <g stroke="#3a2418" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M51 60 L58 64 L51 68" /><path d="M89 60 L82 64 L89 68" /></g>;
  const [dx, dy] = LOOK[look]!;
  return <>{[56, 84].map(cx => <g key={cx} className="nara-eye">
    <ellipse cx={cx} cy="64" rx="5.6" ry="7.2" fill="#3a2418" />
    <g transform={`translate(${dx} ${dy})`}>
      <ellipse cx={cx} cy="66.5" rx="3.8" ry="4" fill="#7a4a2a" />
      <circle cx={cx - 1.8} cy="61.5" r="2" fill="#fff" /><circle cx={cx + 2} cy="67.5" r="0.9" fill="#fff" />
    </g>
    <path d={`M${cx - 6.6} ${58.5} Q${cx} ${54} ${cx + 6.6} ${58.5}`} stroke={C.hair} strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </g>)}</>;
}

type BrowKind = "calm" | "focus" | "raised" | "worried";
const BROWS: Record<BrowKind, string> = {
  calm: "M50 51 Q56 48 62 50 M78 50 Q84 48 90 51",
  focus: "M50 49 L62 52 M78 52 L90 49",
  raised: "M50 51 Q56 48 62 50 M78 47 Q84 43 90 46",
  worried: "M50 52 L62 48.5 M78 48.5 L90 52",
};
const Brows = ({ kind }: { kind: BrowKind }) => <path d={BROWS[kind]} stroke={C.hair} strokeWidth="1.5" fill="none" strokeLinecap="round" />;

type MouthKind = "smile" | "grin" | "flat" | "o" | "wavy";
function Mouth({ kind }: { kind: MouthKind }) {
  if (kind === "grin") return <g><path d="M64 78 Q70 87.5 76 78 Z" fill={C.mouth} /><path d="M66.5 81.8 Q70 85.6 73.5 81.8 Q70 83.2 66.5 81.8 Z" fill="#e98a8a" /></g>;
  if (kind === "o") return <ellipse cx="70" cy="81" rx="2" ry="2.5" fill={C.mouth} />;
  const d = { smile: "M65 79 Q70 84 75 79", flat: "M67 81 L73 81", wavy: "M64 81 Q66.5 79 69 81 Q71.5 83 74 81 Q75 80 76 81" }[kind];
  return <path d={d} stroke={C.mouth} strokeWidth="1.7" fill="none" strokeLinecap="round" />;
}

const FACE: Record<NaraPose, { eyes: EyeKind; look: keyof typeof LOOK; brows: BrowKind; mouth: MouthKind }> = {
  idle: { eyes: "open", look: "none", brows: "calm", mouth: "smile" },
  greet: { eyes: "happy", look: "none", brows: "calm", mouth: "grin" },
  listen: { eyes: "open", look: "side", brows: "calm", mouth: "smile" },
  think: { eyes: "open", look: "up", brows: "raised", mouth: "flat" },
  talk: { eyes: "open", look: "none", brows: "calm", mouth: "smile" },
  point: { eyes: "open", look: "left", brows: "calm", mouth: "smile" },
  type: { eyes: "open", look: "down", brows: "focus", mouth: "smile" },
  scan: { eyes: "open", look: "focus", brows: "focus", mouth: "flat" },
  ask: { eyes: "open", look: "none", brows: "raised", mouth: "o" },
  happy: { eyes: "happy", look: "none", brows: "calm", mouth: "grin" },
  sorry: { eyes: "squeeze", look: "none", brows: "worried", mouth: "wavy" },
  bye: { eyes: "happy", look: "none", brows: "calm", mouth: "grin" },
};

const Tablet = () => <g>
  <rect x="56" y="114" width="28" height="19" rx="2.4" fill="#0f172a" stroke={C.teal} strokeWidth="1" />
  <path d="M60 119 L72 119 M60 123 L77 123 M60 127 L68 127" stroke={C.teal} strokeWidth="1.1" strokeLinecap="round" opacity="0.85" />
  <rect className="nara-caret" x="69.5" y="125.6" width="1.4" height="2.8" fill="#5eead4" />
</g>;

const Magnifier = () => <g className="nara-lens">
  <path d="M101.5 82 L106.5 74" stroke="#374151" strokeWidth="2.6" strokeLinecap="round" />
  <circle cx="110" cy="68.5" r="7" fill={C.teal} fillOpacity="0.22" stroke="#94a3b8" strokeWidth="2" />
  <path d="M106.5 66 Q107.5 63.5 110 63" stroke="#fff" strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.8" />
</g>;

const HoloShield = () => <g opacity="0.95">
  <path d="M14 30 L30 26 L46 30 L46 44 Q46 56 30 63 Q14 56 14 44 Z" fill={C.teal} fillOpacity="0.14" stroke={C.teal} strokeWidth="1.2" />
  <path d="M23 44 L28.5 49.5 L38 38" stroke="#5eead4" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  <path className="nara-scanline" d="M16 33 L44 33" stroke="#5eead4" strokeWidth="0.9" opacity="0.8" />
</g>;

function Effects({ pose }: { pose: NaraPose }) {
  if (pose === "listen") return <g className="nara-wave" stroke={C.teal} strokeWidth="1.6" fill="none" strokeLinecap="round">
    <path d="M31 75 Q27.5 81 31 87" /><path d="M25 71 Q19.5 81 25 91" /><path d="M19 67 Q11.5 81 19 95" />
  </g>;
  if (pose === "think") return <g className="nara-dots" fill="#cbd5e1"><circle cx="106" cy="30" r="1.6" /><circle cx="113" cy="23" r="2.3" /><circle cx="121.5" cy="15.5" r="3.1" /></g>;
  if (pose === "point") return <g className="nara-nudge" stroke={C.teal} strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 100 L8 105.5 L14 111" /><path d="M21 100 L15 105.5 L21 111" opacity="0.6" />
  </g>;
  if (pose === "ask") return <g className="nara-bob"><circle cx="113" cy="25" r="9.5" fill="#0f172a" stroke={C.teal} strokeWidth="1.3" />
    <text x="113" y="29.5" fontSize="13" fontWeight="700" fontFamily="Arial, sans-serif" textAnchor="middle" fill={C.teal}>?</text></g>;
  if (pose === "happy" || pose === "greet") return <g fill={pose === "happy" ? C.gold : C.teal}>
    {[[22, 34, 0], [118, 42, 0.35], [26, 98, 0.7], [114, 100, 0.2]].map(([x, y, delay]) => <path key={`${x}`} className="nara-twinkle" style={{ animationDelay: `${delay}s` }}
      d={`M${x} ${y! - 4} L${x! + 1.2} ${y! - 1.2} L${x! + 4} ${y} L${x! + 1.2} ${y! + 1.2} L${x} ${y! + 4} L${x! - 1.2} ${y! + 1.2} L${x! - 4} ${y} L${x! - 1.2} ${y! - 1.2} Z`} />)}
  </g>;
  if (pose === "sorry") return <path className="nara-bob" d="M100 36 Q104 43 100 46 Q96 43 100 36 Z" fill="#7dd3fc" stroke="#38bdf8" strokeWidth="0.6" />;
  return null;
}

const CSS = `
.nara{--lvl:0;overflow:visible}
.nara-body{transform:translateY(calc(var(--lvl) * -3.5px))}
.nara-head{transform:rotate(calc(var(--lvl) * -4deg));transform-origin:70px 96px}
.nara-eye{transform-box:fill-box;transform-origin:center;animation:nara-blink 4.2s infinite}
@keyframes nara-blink{0%,92%,100%{transform:scaleY(1)}94%,96%{transform:scaleY(.12)}}
.nara-mouth-talk{transform-box:fill-box;transform-origin:center;transform:scaleY(calc(.18 + var(--lvl) * .82))}
.nara-wave{opacity:calc(.15 + var(--lvl) * .85)}
.nara-led{animation:nara-pulse 1.4s ease-in-out infinite}
@keyframes nara-pulse{50%{opacity:.3}}
.nara-arm-wave{animation:nara-wave-arm .6s ease-in-out infinite alternate}
@keyframes nara-wave-arm{from{transform:rotate(-16deg)}to{transform:rotate(14deg)}}
.nara-arm-sway{transform:rotate(calc(var(--lvl) * 14deg))}
.nara-arm-tap{animation:nara-tap .32s ease-in-out infinite alternate}
.nara-late{animation-delay:.16s}
@keyframes nara-tap{to{transform:rotate(-4deg)}}
.nara-caret{animation:nara-pulse .9s steps(1) infinite}
.nara-dots circle{animation:nara-dot 1.2s ease-in-out infinite}
.nara-dots circle:nth-child(2){animation-delay:.2s}.nara-dots circle:nth-child(3){animation-delay:.4s}
@keyframes nara-dot{0%,100%{opacity:.25}50%{opacity:1}}
.nara-bob{animation:nara-bob 1.6s ease-in-out infinite}
@keyframes nara-bob{50%{transform:translateY(-3px)}}
.nara-twinkle{transform-box:fill-box;transform-origin:center;animation:nara-twinkle 1.1s ease-in-out infinite}
@keyframes nara-twinkle{50%{transform:scale(.4);opacity:.4}}
.nara-nudge{animation:nara-nudge .8s ease-in-out infinite}
@keyframes nara-nudge{50%{transform:translateX(-4px)}}
.nara-scanline{animation:nara-scanline 1.4s linear infinite}
@keyframes nara-scanline{from{transform:translateY(0)}to{transform:translateY(24px)}}
.nara-lens{transform-origin:101.5px 82px;animation:nara-lens 1.6s ease-in-out infinite}
@keyframes nara-lens{50%{transform:rotate(-12deg)}}
.nara-bow{transform-origin:70px 170px;animation:nara-bow 1.8s ease-in-out infinite}
@keyframes nara-bow{40%,60%{transform:rotate(-5deg)}}
@media (prefers-reduced-motion:reduce){.nara *{animation:none!important}.nara-body,.nara-head,.nara-arm-sway{transform:none}}
`;
