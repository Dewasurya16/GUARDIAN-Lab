"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

interface ScrollReveal3DProps {
  children: ReactNode;
  delayMs?: number;
  className?: string;
  direction?: "up" | "left" | "right";
}

/**
 * GPU-accelerated 3D perspective scroll reveal (translate + rotateX/Y + scale + opacity).
 * Progressive-enhancement safe: renders visible on SSR so content is never hidden if
 * hydration is delayed, and animates cleanly as below-the-fold sections enter viewport.
 */
export function ScrollReveal3D({
  children,
  delayMs = 0,
  className = "",
  direction = "up",
}: ScrollReveal3DProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<"ssr" | "hidden" | "visible">("ssr");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined"
    ) {
      setPhase("visible");
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.top <= window.innerHeight * 0.94) {
      setPhase("visible");
      return;
    }

    setPhase("hidden");

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          setPhase("visible");
          observer.unobserve(el);
        }
      },
      { threshold: 0.05, rootMargin: "0px 0px -40px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hiddenTransform =
    direction === "left"
      ? "perspective(1100px) translate3d(-44px, 24px, -30px) rotateY(7deg) scale(0.96)"
      : direction === "right"
        ? "perspective(1100px) translate3d(44px, 24px, -30px) rotateY(-7deg) scale(0.96)"
        : "perspective(1100px) translate3d(0, 52px, -36px) rotateX(9deg) scale(0.95)";

  const isHidden = phase === "hidden";

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: isHidden ? 0 : 1,
        transform: isHidden
          ? hiddenTransform
          : "perspective(1100px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) scale(1)",
        transition:
          phase === "ssr"
            ? "none"
            : `transform 820ms cubic-bezier(0.16, 1, 0.3, 1) ${delayMs}ms, opacity 680ms ease-out ${delayMs}ms`,
        willChange: "transform, opacity",
      }}
    >
      {children}
    </div>
  );
}
