"use client";

import React, { useEffect, useRef, useState } from "react";
import { IDLE_ACT_POSE, idleGapMs, nextIdleAct, nextTalkGesture, talkGestureMs, type IdleAct, type NaraPose, type TalkGesture } from "./pose";
import { calmLevel, NOD_REST, nodStep, smoothLevel } from "./voice-level";
import { moodIdleActs, VISEME_START, visemeStep, vowelSequence, type DianMood } from "@/features/assistant/dian-speech";

/**
 * Dian as a chibi character: a teenage cybersecurity expert in a uniform styled on the Kejaksaan RI daily uniform
 * (PDH, PERJA 2/2018 lampiran I: coklat tua, gold shoulder boards, green sleeve emblem, black name plate, black cap
 * with gold piping). The badge is a generic gold shield, not the official Adhyaksa emblem.
 *
 * Moves with sound: `level()` (0–1, the user's voice while listening, Dian's own while talking) is read every frame
 * and drives the bounce, head tilt, mouth and sound waves through the CSS variable --lvl. Decorative (aria-hidden):
 * the panel already says what the assistant is doing. Animations stop under prefers-reduced-motion.
 */
export function NaraCharacter({ pose: requested, talking, level, mood = null, speech = "", calm = false, className = "" }: {
  pose: NaraPose; talking: boolean; level?: () => number;
  /** How the dashboard stands (from Ringkasan): her resting face, headset light and idle acts follow it. */
  mood?: DianMood | null;
  /** What she is saying, for the mouth shape of each syllable. */
  speech?: string;
  /** The analyst asked for less movement: no idle acts, talking gestures or nods. */
  calm?: boolean;
  className?: string;
}) {
  const root = useRef<SVGSVGElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  // While idle she does a small random act every 6 to 12 seconds (wave, hop, look around, check her tablet...),
  // and waves when the pointer comes near. The voice session's poses always win over these.
  const [act, setAct] = useState<IdleAct | null>(null);
  const lastAct = useRef<IdleAct | null>(null);
  const idle = requested === "idle";
  useEffect(() => {
    if (!idle || calm || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setAct(null); return; }
    let timer = 0;
    const rest = () => { setAct(null); timer = window.setTimeout(perform, idleGapMs()); };
    const perform = () => {
      const next = nextIdleAct(lastAct.current, Math.random, moodIdleActs(moodRef.current));
      lastAct.current = next;
      setAct(next);
      timer = window.setTimeout(rest, IDLE_ACT_POSE[next].ms);
    };
    timer = window.setTimeout(perform, 2500 + idleGapMs() / 3);
    return () => window.clearTimeout(timer);
  }, [idle, calm]);
  const greetPointer = () => {
    if (!idle || act || calm || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    lastAct.current = "wave";
    setAct("wave");
    window.setTimeout(() => setAct((current) => (current === "wave" ? null : current)), IDLE_ACT_POSE.wave.ms);
  };
  const pose = idle && act ? IDLE_ACT_POSE[act].pose : requested;

  // While talking she moves between gestures (open hands, a raised finger...), each held 1.4 to 2.8 s.
  const [gesture, setGesture] = useState<TalkGesture | null>(null);
  useEffect(() => {
    if (!talking || calm || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setGesture(null); return; }
    let timer = 0, last: TalkGesture | null = null;
    const change = () => {
      last = nextTalkGesture(last);
      setGesture(last);
      timer = window.setTimeout(change, talkGestureMs());
    };
    timer = window.setTimeout(change, 250);
    return () => window.clearTimeout(timer);
  }, [talking, calm]);

  // Mouth shapes follow the syllables of what she says. Set on the element from the animation frame, not through
  // React state, so sixty updates a second never re-render the character.
  const vowels = useRef<string[]>([]);
  const viseme = useRef(VISEME_START);
  const talkingRef = useRef(talking);
  talkingRef.current = talking;
  useEffect(() => {
    vowels.current = vowelSequence(speech);
    viseme.current = VISEME_START;
    root.current?.removeAttribute("data-vowel");
  }, [speech]);
  useEffect(() => {
    const el = root.current;
    if (!el || !level) return;
    const still = calm || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let value = 0, slow = 0, nod = NOD_REST, frame = 0;
    const tick = () => {
      const now = performance.now();
      value = smoothLevel(value, Math.min(1, Math.max(0, level() || 0)));
      // The mouth follows the voice closely (--lvl); head and body follow the slowed level (--calm), or they shake.
      slow = calmLevel(slow, value);
      el.style.setProperty("--lvl", value < 0.005 ? "0" : value.toFixed(3));
      el.style.setProperty("--calm", slow < 0.005 ? "0" : slow.toFixed(3));
      if (talkingRef.current && !still) {
        const next = visemeStep(viseme.current, value, now);
        if (next.index !== viseme.current.index && vowels.current.length) el.dataset.vowel = vowels.current[next.index % vowels.current.length];
        // A nod only when the voice opens again after a pause (a new word or phrase), not on every held syllable.
        nod = nodStep(nod, !viseme.current.open && next.open && value > 0.3, now);
        viseme.current = next;
      } else nod = nodStep(nod, false, now);
      el.style.setProperty("--beat", nod.value.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); el.style.setProperty("--lvl", "0"); el.style.setProperty("--beat", "0"); el.style.setProperty("--calm", "0"); el.removeAttribute("data-vowel"); viseme.current = VISEME_START; };
  }, [level, calm]);

  // A short squash-and-stretch whenever the pose changes, so a new gesture reads as a reaction, not a cut.
  const popRef = useRef<SVGGElement>(null);
  const firstPose = useRef(true);
  useEffect(() => {
    const el = popRef.current;
    if (!el) return;
    if (firstPose.current) { firstPose.current = false; return; }
    el.classList.remove("nara-pop");
    void el.getBoundingClientRect();
    el.classList.add("nara-pop");
  }, [pose]);

  // At rest her face shows how things stand; any gesture or voice pose keeps its own face.
  const face = pose === "idle" && mood !== "aman" && mood ? MOOD_FACE[mood] : FACE[pose];
  const [left, right] = pose === "talk" && gesture ? TALK_ARMS[gesture] : ARMS[pose];
  return <svg ref={root} viewBox="0 0 140 180" aria-hidden="true" focusable="false" data-pose={pose} data-mood={mood ?? undefined} data-act={idle && act ? act : undefined}
    onPointerEnter={greetPointer} className={`nara ${idle && act ? `nara-act-${act}` : ""} ${className}`}>
    <style>{CSS}</style>
    <g className="nara-motes" fill={C.teal}>
      {[[24, 150, 0], [114, 140, 1.3], [34, 118, 2.4], [108, 104, 3.5], [20, 86, 4.4]].map(([x, y, delay]) =>
        <circle key={`${x}-${y}`} className="nara-mote" cx={x} cy={y} r={delay! % 2 > 1 ? 1.1 : 1.6} style={{ animationDelay: `${delay}s` }} />)}
    </g>
    <ellipse className="nara-ring" cx="70" cy="171" rx="34" ry="6" fill="none" stroke={C.teal} strokeWidth="0.9" />
    <ellipse className="nara-shadow" cx="70" cy="173" rx="28" ry="4" fill="#000" opacity="0.22" />
    {pose === "scan" ? <HoloShield /> : null}
    <g className={pose === "bye" ? "nara-bow" : pose === "talk" ? "nara-sway" : "nara-breathe"}>
     <g className="nara-float">
      <g ref={popRef}>
      <g className="nara-body">
        {/* back hair (bob) */}
        <g className="nara-head"><g className="nara-head-idle"><g className="nara-hair"><path d="M31 62 Q28 26 70 21 Q112 26 109 62 L111 90 Q103 97 95 91 L93 72 L47 72 L45 91 Q37 97 29 90 Z" fill={C.hair} /></g></g></g>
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
        <text x="59" y="109.9" fontSize="3.2" fontWeight="700" fontFamily="Arial, sans-serif" textAnchor="middle" fill="#fff" letterSpacing="0.3">DIAN</text>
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

        <g className="nara-head"><g className="nara-head-idle">
          <ellipse cx="70" cy="62" rx="33" ry="31" fill={C.skin} />
          <ellipse cx="48" cy="75" rx="5" ry="2.6" fill="#f59e9e" opacity="0.55" /><ellipse cx="92" cy="75" rx="5" ry="2.6" fill="#f59e9e" opacity="0.55" />
          <Eyes kind={face.eyes} look={face.look} glance={face.look === "none"} />
          {/* bangs and side locks */}
          <path d="M37 58 Q36 29 70 25.5 Q104 29 103 58 Q98 45 92 50 Q88 39 80 46 Q74 35 66 46 Q58 37 52 50 Q46 42 37 58 Z" fill={C.hair} />
          <g className="nara-hair"><path d="M37 52 Q31 72 38 91 Q42 80 41 60 Z M103 52 Q109 72 102 91 Q98 80 99 60 Z" fill={C.hair} /></g>
          <path d="M52 33 Q62 28 72 29" stroke={C.hairShine} strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <g className="nara-brows"><Brows kind={face.brows} /></g>
          {talking ? <TalkingMouth /> : <Mouth kind={face.mouth} />}
          {/* black cap (pet) with gold piping and a small generic emblem */}
          <path d="M37.5 35 Q43 16 72 13.5 Q99 13.5 105 31 Q90 26 72 28 Q52 29 37.5 35 Z" fill={C.cap} />
          <path d="M37.5 35 Q52 29 72 28 Q90 26 105 31" stroke={C.gold} strokeWidth="1.6" fill="none" />
          <path d="M60 15.5 Q74 20 92 17" stroke="#2c2934" strokeWidth="1" fill="none" />
          <circle cx="54" cy="25" r="3.3" fill={C.gold} stroke={C.goldDark} strokeWidth="0.5" /><circle cx="54" cy="25" r="1.3" fill={C.cap} />
          {/* headset: ear cup, status light, microphone */}
          <path d="M104 56 Q107 41 101 32" stroke="#1f2937" strokeWidth="2.6" fill="none" />
          <rect x="99.5" y="55.5" width="9.5" height="15.5" rx="4.2" fill="#1f2937" stroke={C.teal} strokeWidth="1.2" />
          <circle className="nara-led" cx="104.2" cy="59.5" r="1.4" fill={LED[mood ?? "aman"]} />
          <path d="M102.5 70 Q99 84 85 85" stroke="#374151" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <circle cx="84" cy="85" r="2" fill={C.teal} />
        </g></g>

        {pose === "type" ? <Tablet /> : null}
        <Arm side="left" angle={left.angle} motion={left.motion} finger={pose === "point" || (pose === "talk" && gesture === "finger")} />
        <Arm side="right" angle={right.angle} motion={right.motion} />
        {pose === "scan" ? <Magnifier /> : null}
      </g>
      </g>
     </g>
    </g>
    <Effects pose={pose} />
  </svg>;
}

const C = {
  skin: "#f2c6a0", skinShade: "#e3ab85", hair: "#2b2230", hairShine: "#4d3d57", uniform: "#5b3a2e", uniformDark: "#4a2d22", skirt: "#53352a",
  seam: "#3a2219", gold: "#d6a93b", goldDark: "#a8802a", board: "#b38f32", green: "#2f8f4e", cap: "#17151c", teal: "#2dd4bf", mouth: "#8a3b3b",
};

type Motion = "wave" | "talk-l" | "talk-r" | "tap" | "tap-late" | "idle" | undefined;
const arm = (angle: number, motion?: Motion) => ({ angle, motion });
/** Arm angles in degrees from hanging down (viewer's left arm, viewer's right arm). */
const ARMS: Record<NaraPose, [ReturnType<typeof arm>, ReturnType<typeof arm>]> = {
  idle: [arm(14), arm(-14, "idle")],
  greet: [arm(150, "wave"), arm(-14)],
  bye: [arm(150, "wave"), arm(-14)],
  listen: [arm(160), arm(-14)], // hand cupped by the cheek
  think: [arm(14), arm(125)], // hand under the chin
  talk: [arm(24, "talk-l"), arm(-14, "talk-r")], // explaining with both hands, out of step
  point: [arm(92), arm(-14)], // points left, at the page
  type: [arm(-30, "tap"), arm(30, "tap-late")], // both hands on the tablet
  scan: [arm(14), arm(-150)], // holds the magnifier up
  ask: [arm(50), arm(-14)], // palm up
  happy: [arm(172), arm(-172)],
  sorry: [arm(168), arm(-14)], // hand behind the head
  alert: [arm(138), arm(-138)], // both hands up: "oh no"
};

/** Arms for each talking gesture; the small talk-l / talk-r motion keeps the hands alive while a gesture is held. */
const TALK_ARMS: Record<TalkGesture, [ReturnType<typeof arm>, ReturnType<typeof arm>]> = {
  explain: [arm(58, "talk-l"), arm(-18, "talk-r")], // one palm out to the side
  open: [arm(62, "talk-l"), arm(-62, "talk-r")], // both hands open
  right: [arm(16, "talk-l"), arm(-76, "talk-r")],
  finger: [arm(128), arm(-16, "talk-r")], // a raised finger: "one thing to note"
  chest: [arm(-38), arm(-20, "talk-r")], // hand on her chest
  rest: [arm(22, "talk-l"), arm(-22, "talk-r")],
};

const SHOULDER = { left: [51, 104], right: [89, 104] } as const;
function Arm({ side, angle, motion, finger }: { side: "left" | "right"; angle: number; motion?: Motion; finger?: boolean }) {
  const [x, y] = SHOULDER[side];
  const motionClass = motion === "tap-late" ? "nara-arm-tap nara-late" : motion ? `nara-arm-${motion}` : undefined;
  // A CSS rotation (not the SVG transform attribute) so the arm swings smoothly into each new pose.
  return <g className="nara-arm" style={{ transform: `rotate(${angle}deg)`, transformOrigin: `${x}px ${y}px` }}>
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
function Eyes({ kind, look, glance }: { kind: EyeKind; look: keyof typeof LOOK; glance: boolean }) {
  if (kind === "happy") return <g stroke="#3a2418" strokeWidth="2.2" fill="none" strokeLinecap="round"><path d="M50.5 65 Q56 58 61.5 65" /><path d="M78.5 65 Q84 58 89.5 65" /></g>;
  if (kind === "squeeze") return <g stroke="#3a2418" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M51 60 L58 64 L51 68" /><path d="M89 60 L82 64 L89 68" /></g>;
  const [dx, dy] = LOOK[look]!;
  return <>{[56, 84].map(cx => <g key={cx} className="nara-eye">
    <ellipse cx={cx} cy="64" rx="5.6" ry="7.2" fill="#3a2418" />
    <g transform={`translate(${dx} ${dy})`}><g className={glance ? "nara-glance" : undefined}>
      <ellipse cx={cx} cy="66.5" rx="3.8" ry="4" fill="#7a4a2a" />
      <circle cx={cx - 1.8} cy="61.5" r="2" fill="#fff" /><circle cx={cx + 2} cy="67.5" r="0.9" fill="#fff" />
    </g></g>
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

/** One shape per vowel; [data-vowel] on the root picks which shows, and "a" shows before the first syllable. */
const TalkingMouth = () => <g className="nara-mouth-talk">
  <g className="nara-v nara-v-a"><ellipse cx="70" cy="81" rx="4.2" ry="3.6" fill={C.mouth} /><ellipse cx="70" cy="83" rx="2.5" ry="1.3" fill="#e98a8a" /></g>
  <ellipse className="nara-v nara-v-i" cx="70" cy="81" rx="5" ry="1.7" fill={C.mouth} />
  <ellipse className="nara-v nara-v-u" cx="70" cy="81" rx="2" ry="2.6" fill={C.mouth} />
  <g className="nara-v nara-v-e"><ellipse cx="70" cy="81" rx="4.6" ry="2.5" fill={C.mouth} /><ellipse cx="70" cy="82.3" rx="2.6" ry="0.9" fill="#e98a8a" /></g>
  <ellipse className="nara-v nara-v-o" cx="70" cy="81" rx="3" ry="3.7" fill={C.mouth} />
</g>;

const LED: Record<DianMood, string> = { aman: C.teal, waspada: "#fbbf24", bahaya: "#fb7185" };

type MouthKind = "smile" | "grin" | "flat" | "o" | "wavy";
function Mouth({ kind }: { kind: MouthKind }) {
  if (kind === "grin") return <g><path d="M64 78 Q70 87.5 76 78 Z" fill={C.mouth} /><path d="M66.5 81.8 Q70 85.6 73.5 81.8 Q70 83.2 66.5 81.8 Z" fill="#e98a8a" /></g>;
  if (kind === "o") return <ellipse cx="70" cy="81" rx="2" ry="2.5" fill={C.mouth} />;
  const d = { smile: "M65 79 Q70 84 75 79", flat: "M67 81 L73 81", wavy: "M64 81 Q66.5 79 69 81 Q71.5 83 74 81 Q75 80 76 81" }[kind];
  return <path d={d} stroke={C.mouth} strokeWidth="1.7" fill="none" strokeLinecap="round" />;
}

const MOOD_FACE: Record<"waspada" | "bahaya", (typeof FACE)[NaraPose]> = {
  waspada: { eyes: "open", look: "none", brows: "calm", mouth: "flat" },
  bahaya: { eyes: "open", look: "none", brows: "worried", mouth: "flat" },
};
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
  alert: { eyes: "open", look: "none", brows: "worried", mouth: "o" },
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
.nara-float{animation:nara-float 3.4s ease-in-out infinite}
@keyframes nara-float{50%{transform:translateY(-2.6px)}}
.nara-shadow{transform-box:fill-box;transform-origin:center;animation:nara-shadow 3.4s ease-in-out infinite}
@keyframes nara-shadow{50%{transform:scaleX(.86);opacity:.14}}
.nara-ring{transform-box:fill-box;transform-origin:center;opacity:0;animation:nara-ring 3.2s ease-out infinite}
@keyframes nara-ring{0%{transform:scale(.7);opacity:0}25%{opacity:.45}100%{transform:scale(1.15);opacity:0}}
.nara-head-idle{transform-origin:70px 96px;animation:nara-head-idle 5.6s ease-in-out infinite}
@keyframes nara-head-idle{0%,100%{transform:rotate(-1.6deg)}50%{transform:rotate(1.8deg)}}
.nara-hair{transform-origin:70px 30px;animation:nara-hair 5.6s ease-in-out infinite;animation-delay:-.4s}
@keyframes nara-hair{0%,100%{transform:skewX(-1.2deg)}50%{transform:skewX(1.4deg)}}
.nara-glance{animation:nara-glance 7.5s ease-in-out infinite}
@keyframes nara-glance{0%,38%,100%{transform:translate(0,0)}42%,52%{transform:translate(-1.8px,.3px)}57%,66%{transform:translate(1.6px,-.4px)}70%{transform:translate(0,0)}}
.nara-arm{transition:transform .42s cubic-bezier(.34,1.45,.64,1)}
.nara-arm-idle{animation:nara-arm-idle 4.2s ease-in-out infinite}
@keyframes nara-arm-idle{0%,100%{transform:rotate(0)}50%{transform:rotate(-7deg)}}
.nara-mote{opacity:0;animation:nara-mote 5.5s ease-in-out infinite}
@keyframes nara-mote{0%{transform:translateY(0);opacity:0}20%{opacity:.55}100%{transform:translateY(-34px);opacity:0}}
.nara-act-hop .nara-float{animation:nara-hop .65s cubic-bezier(.3,.7,.4,1) 2}
@keyframes nara-hop{0%,100%{transform:translateY(0)}45%{transform:translateY(-11px)}}
.nara-act-hop .nara-shadow{animation:nara-hop-shadow .65s ease-in-out 2}
@keyframes nara-hop-shadow{45%{transform:scaleX(.62);opacity:.08}}
.nara-act-look .nara-head-idle{animation:nara-look 2.6s ease-in-out}
@keyframes nara-look{0%,100%{transform:rotate(0)}20%,40%{transform:rotate(-7deg)}60%,80%{transform:rotate(6deg)}}
.nara-act-look .nara-glance{animation:nara-look-eyes 2.6s ease-in-out}
@keyframes nara-look-eyes{0%,100%{transform:translate(0,0)}20%,40%{transform:translate(-2.2px,0)}60%,80%{transform:translate(2.2px,0)}}
.nara-act-stretch .nara-float{transform-origin:70px 170px;animation:nara-stretch 1.8s ease-in-out}
@keyframes nara-stretch{0%,100%{transform:scale(1,1)}40%,60%{transform:translateY(-2px) scale(.98,1.04)}}
.nara-act-stretch .nara-eye{animation:nara-sleepy 1.8s ease-in-out}
@keyframes nara-sleepy{30%,70%{transform:scaleY(.15)}}
.nara-pop{transform-origin:70px 170px;animation:nara-pop .42s cubic-bezier(.34,1.6,.64,1)}
@keyframes nara-pop{0%{transform:scale(1,1)}35%{transform:scale(1.04,.95)}70%{transform:scale(.98,1.03)}100%{transform:scale(1,1)}}
.nara-body{transform:translateY(calc(var(--calm,0) * -3px))}
.nara-head{transform:translateY(calc(var(--beat,0) * 1.2px)) rotate(calc(var(--calm,0) * -2.5deg + var(--beat,0) * 2.2deg));transform-origin:70px 96px}
.nara-brows{transform:translateY(calc(var(--beat,0) * -1.2px))}
.nara-eye{transform-box:fill-box;transform-origin:center;animation:nara-blink 4.2s infinite}
@keyframes nara-blink{0%,92%,100%{transform:scaleY(1)}94%,96%{transform:scaleY(.12)}}
.nara-mouth-talk{transform-box:fill-box;transform-origin:center;transform:scaleY(calc(.18 + var(--lvl) * .82))}
.nara-wave{opacity:calc(.15 + var(--lvl) * .85)}
.nara-led{animation:nara-pulse 1.4s ease-in-out infinite}
.nara[data-mood="bahaya"] .nara-led{animation-duration:.7s}
.nara-v{display:none}
.nara:not([data-vowel]) .nara-v-a,.nara[data-vowel="a"] .nara-v-a,.nara[data-vowel="i"] .nara-v-i,.nara[data-vowel="u"] .nara-v-u,.nara[data-vowel="e"] .nara-v-e,.nara[data-vowel="o"] .nara-v-o{display:inline}
@keyframes nara-pulse{50%{opacity:.3}}
.nara-arm-wave{animation:nara-wave-arm .6s ease-in-out infinite alternate}
@keyframes nara-wave-arm{from{transform:rotate(-16deg)}to{transform:rotate(14deg)}}
.nara-arm-tap{animation:nara-tap .32s ease-in-out infinite alternate}
.nara-arm-talk-l{animation:nara-talk-l 2.2s ease-in-out infinite}
@keyframes nara-talk-l{0%,100%{transform:rotate(0)}30%{transform:rotate(10deg)}65%{transform:rotate(-5deg)}}
.nara-arm-talk-r{animation:nara-talk-r 2.7s ease-in-out infinite;animation-delay:-.9s}
@keyframes nara-talk-r{0%,100%{transform:rotate(0)}40%{transform:rotate(-10deg)}72%{transform:rotate(4deg)}}
.nara-sway{transform-origin:70px 170px;animation:nara-sway 4.6s ease-in-out infinite}
@keyframes nara-sway{0%,100%{transform:rotate(-1.6deg)}50%{transform:rotate(1.6deg)}}
.nara-breathe{transform-origin:70px 170px;animation:nara-breathe 3.8s ease-in-out infinite}
@keyframes nara-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.008,1.018)}}
.nara[data-pose="type"] .nara-head-idle{animation:nara-type-nod 1.4s ease-in-out infinite}
@keyframes nara-type-nod{0%,100%{transform:rotate(-1deg) translateY(0)}50%{transform:rotate(1.2deg) translateY(1px)}}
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
@media (prefers-reduced-motion:reduce){.nara *{animation:none!important;transition:none!important}.nara-body,.nara-head,.nara-brows{transform:none}.nara-ring{opacity:0}}
`;
