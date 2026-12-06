import React, { type SVGProps } from "react";

export const GUARDIANS_MONOLITH_PATHS = {
  /** Outer architectural shield forming the bold capital "G" body with a 45-degree perimeter cut. */
  body: "M12 6 H45 L36.5 15 H21 V38.5 L32 46.75 L43 38.5 V37.5 H31 V29.5 H52 V43 L32 58 L12 43 Z",
  /** Detached upper-right perimeter prism completing the architectural shield silhouette. */
  prism: "M52 6 V24.5 H33.5 Z",
} as const;

export interface GuardiansLogoMarkProps extends Omit<SVGProps<SVGSVGElement>, "width" | "height"> {
  size?: number;
  decorative?: boolean;
  label?: string;
}

/**
 * GUARDIANS Concept A ("Monolith G-Shield") architectural vector mark.
 * Automatically renders in Deep Forest (#1E4635) in Light Mode and Muted Terracotta (#B24F3F) in Dark Mode
 * via the semantic `text-terracotta` (`--accent-primary`) design token.
 */
export function GuardiansLogoMark({
  size = 28,
  decorative = true,
  label = "Logo GUARDIANS",
  className = "",
  ...rest
}: GuardiansLogoMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="currentColor"
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? "true" : undefined}
      aria-label={decorative ? undefined : label}
      className={`shrink-0 text-terracotta transition-colors duration-200 ${className}`.trim()}
      {...rest}
    >
      <path d={GUARDIANS_MONOLITH_PATHS.body} />
      <path d={GUARDIANS_MONOLITH_PATHS.prism} />
    </svg>
  );
}

export interface GuardiansLogoProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  className?: string;
}

const SIZE_SPEC = {
  sm: { mark: 22, title: "text-xs tracking-[0.2em]", subtitle: "text-[10px]" },
  md: { mark: 28, title: "text-sm tracking-[0.22em]", subtitle: "text-[10px]" },
  lg: { mark: 36, title: "text-base tracking-[0.24em]", subtitle: "text-xs" },
} as const;

/**
 * Unified GUARDIANS brand lockup combining the Monolith G-Shield mark and editorial wordmark.
 */
export function GuardiansLogo({
  size = "md",
  subtitle,
  className = "",
}: GuardiansLogoProps) {
  const spec = SIZE_SPEC[size];
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`.trim()}>
      <GuardiansLogoMark size={spec.mark} decorative />
      <span className="flex flex-col leading-none">
        <span className={`font-bold text-ink uppercase ${spec.title}`}>
          GUARDIANS
        </span>
        {subtitle ? (
          <span
            className={`font-mono-data mt-1 font-medium tracking-[0.14em] text-stone uppercase ${spec.subtitle}`}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
