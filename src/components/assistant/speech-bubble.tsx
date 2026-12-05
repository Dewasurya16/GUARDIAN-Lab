"use client";

import { useEffect, useRef, useState } from "react";

// About the pace of her voice, a little ahead of it, so the text never trails behind what is heard.
const CHAR_MS = 38;

/**
 * What Dian is saying, typed out as she says it. The typing is for the eye only: screen readers get the whole
 * sentence once (the panel is a live region), never letter by letter. Under reduced motion it shows at once.
 * Long readings (a summary can be 1200 characters) scroll inside the bubble and follow the newest line, unless the
 * user scrolled up to reread.
 */
export function SpeechBubble({ text, side = "right" }: { text: string; side?: "left" | "right" }) {
  const [shown, setShown] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const userScrolled = useRef(false);

  useEffect(() => {
    userScrolled.current = false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(text.length);
      return;
    }
    setShown(0);
    const started = performance.now();
    let frame = 0;
    const tick = () => {
      const count = Math.min(text.length, Math.floor((performance.now() - started) / CHAR_MS) + 1);
      setShown(count);
      if (count < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text]);

  useEffect(() => {
    const el = box.current;
    if (el && !userScrolled.current) el.scrollTop = el.scrollHeight;
  }, [shown]);

  const onScroll = () => {
    const el = box.current;
    if (el) userScrolled.current = el.scrollHeight - el.scrollTop - el.clientHeight > 24;
  };

  const typing = shown < text.length;
  return (
    <div className={`relative mt-2 rounded-xl ${side === "right" ? "rounded-br-sm" : "rounded-bl-sm"} border border-teal-400/30 bg-teal-400/10 text-teal-100`}>
      <p className="sr-only">{text}</p>
      <div ref={box} onScroll={onScroll} aria-hidden="true" className="max-h-[min(14rem,35dvh)] overflow-y-auto px-3 py-2 leading-relaxed">
        {text.slice(0, shown)}
        {typing ? <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse bg-current" /> : null}
      </div>
      {/* Tail toward Dian, who stands below the panel on the right. The teal classes map to the theme accent (globals.css). */}
      <span aria-hidden="true" className={`absolute -bottom-[7px] ${side === "right" ? "right-6" : "left-6"} h-3 w-3 rotate-45 border-r border-b border-teal-400/30 bg-teal-400/10`} />
    </div>
  );
}
