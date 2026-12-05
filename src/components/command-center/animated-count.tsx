"use client";

import { useEffect, useRef, useState } from "react";
import { easeOutCubic } from "@/components/command-center/chart-math";

const COUNT_UP_MS = 900;

function useCountUp(target: number): number {
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    fromRef.current = target;
    if (from === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = (now - start) / COUNT_UP_MS;
      setValue(Math.round(from + (target - from) * easeOutCubic(progress)));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);

  return value;
}

const NUMBER = new Intl.NumberFormat("id-ID");

/** A number that counts up to its value; screen readers get the final value once instead of every frame. */
export function AnimatedCount({ value, className = "" }: { value: number; className?: string }) {
  const shown = useCountUp(value);
  return (
    <>
      <span aria-hidden="true" className={className}>
        {NUMBER.format(shown)}
      </span>
      <span className="sr-only">{NUMBER.format(value)}</span>
    </>
  );
}
