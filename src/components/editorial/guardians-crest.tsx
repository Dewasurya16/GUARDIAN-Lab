import Link from "next/link";

interface GuardiansCrestProps {
  href?: string;
  subtitle?: string;
  compact?: boolean;
  onClick?: () => void;
}

/**
 * Original geometric GUARDIANS shield-monogram crest crafted for the
 * Editorial 3D header, preloader, mega-menu, login portal, and SOC shell.
 */
export function GuardiansShieldMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 36"
      fill="none"
      className={className}
    >
      <path
        d="M18 2.5L31.5 8.5V18.2C31.5 25.8 25.6 31.3 18 33.5C10.4 31.3 4.5 25.8 4.5 18.2V8.5L18 2.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M18 7.5L26.5 11.4V17.9C26.5 22.9 22.8 26.6 18 28.2C13.2 26.6 9.5 22.9 9.5 17.9V11.4L18 7.5Z"
        stroke="var(--accent-primary)"
        strokeWidth="1.25"
        strokeOpacity="0.85"
      />
      <path
        d="M18 12.5V23M13.5 17.75H22.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
      <rect
        x="16.25"
        y="16"
        width="3.5"
        height="3.5"
        fill="var(--accent-primary)"
      />
    </svg>
  );
}

export function GuardiansCrest({
  href = "/",
  subtitle,
  compact = false,
  onClick,
}: GuardiansCrestProps) {
  const inner = (
    <span className="inline-flex items-center gap-2.5 text-white">
      <GuardiansShieldMark className={compact ? "h-6 w-6" : "h-7 w-7"} />
      <span className="flex flex-col leading-none">
        <span className="font-editorial text-lg font-bold tracking-[0.22em] sm:text-xl">
          GUARDIANS
        </span>
        {subtitle ? (
          <span className="font-mono-data mt-0.5 text-[9px] font-semibold tracking-[0.22em] text-teal-400 uppercase">
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );

  if (!href) {
    return inner;
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label="Beranda GUARDIANS"
      className="inline-flex min-h-11 items-center px-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-400"
    >
      {inner}
    </Link>
  );
}
