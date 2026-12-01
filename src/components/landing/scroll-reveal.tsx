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
 * Reveals cleanly on viewport intersection and stays instant under prefers-reduced-motion.
 */
export function ScrollReveal3D({
  children,
  delayMs = 0,
  className = "",
  direction = "up",
}: ScrollReveal3DProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.unobserve(el);
        }
      },
      { threshold: 0.14, rootMargin: "0px 0px -60px 0px" },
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

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible
          ? "perspective(1100px) translate3d(0, 0, 0) rotateX(0deg) rotateY(0deg) scale(1)"
          : hiddenTransform,
        transition: `transform 820ms cubic-bezier(0.16, 1, 0.3, 1) ${delayMs}ms, opacity 680ms ease-out ${delayMs}ms`,
        willChange: "transform, opacity",
      }}
    >
      {children}
    </div>
  );
}
