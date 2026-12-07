import React from "react";

export type SocNavIconKey =
  | "summary"
  | "history"
  | "cases"
  | "audit"
  | "telegram"
  | "mcp"
  | "users"
  | "security"
  | "osint"
  | "phishing"
  | "qr"
  | "malware"
  | "web"
  | "os"
  | "breach"
  | "ss7";

/**
 * Crisp 18x18 geometric SVG icons tailored to GUARDIANS Editorial-Architectural design language.
 */
export function SocNavIcon({
  name,
  className = "",
}: {
  name: SocNavIconKey;
  className?: string;
}) {
  const baseProps = {
    xmlns: "http://www.w3.org/2000/svg",
    width: 18,
    height: 18,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    className: `shrink-0 ${className}`.trim(),
  };

  switch (name) {
    case "summary":
      return (
        <svg {...baseProps}>
          <rect x="2.75" y="2.75" width="6" height="6" rx="1.2" />
          <rect x="11.25" y="2.75" width="6" height="4" rx="1.2" />
          <rect x="11.25" y="9.25" width="6" height="8" rx="1.2" />
          <rect x="2.75" y="11.25" width="6" height="6" rx="1.2" />
        </svg>
      );
    case "history":
      return (
        <svg {...baseProps}>
          <circle cx="10" cy="10" r="7" />
          <path d="M10 6.2V10L12.6 11.8" />
        </svg>
      );
    case "cases":
      return (
        <svg {...baseProps}>
          <path d="M2.75 6.25C2.75 5.42 3.42 4.75 4.25 4.75H7.6L9.1 6.5H15.75C16.58 6.5 17.25 7.17 17.25 8V14.75C17.25 15.58 16.58 16.25 15.75 16.25H4.25C3.42 16.25 2.75 15.58 2.75 14.75V6.25Z" />
        </svg>
      );
    case "audit":
      return (
        <svg {...baseProps}>
          <path d="M5 3.25H13.5L16.25 6V16.75H5V3.25Z" />
          <path d="M7.75 9.25H13.25M7.75 12.5H11.5" />
        </svg>
      );
    case "telegram":
      return (
        <svg {...baseProps}>
          <path d="M17.25 3.5L2.75 9.3L7.85 11.2L15.1 5.8L9.8 12.1L14.8 16.25L17.25 3.5Z" />
        </svg>
      );
    case "mcp":
      return (
        <svg {...baseProps}>
          <circle cx="5" cy="10" r="2.2" />
          <circle cx="15" cy="5.5" r="2.2" />
          <circle cx="15" cy="14.5" r="2.2" />
          <path d="M7.1 9.1L12.9 6.4M7.1 10.9L12.9 13.6" />
        </svg>
      );
    case "security":
      return (
        <svg {...baseProps}>
          <rect x="4.5" y="8.5" width="9" height="7" rx="1.2" />
          <path d="M6.5 8.5V6.2C6.5 4.4 7.6 3.3 9 3.3C10.4 3.3 11.5 4.4 11.5 6.2V8.5" />
          <path d="M9 11.4V12.8" />
        </svg>
      );
    case "users":
      return (
        <svg {...baseProps}>
          <circle cx="8" cy="7.2" r="2.4" />
          <path d="M3.5 15.8C4.1 13.2 5.8 11.9 8 11.9C10.2 11.9 11.9 13.2 12.5 15.8" />
          <circle cx="13.8" cy="8.2" r="1.8" />
          <path d="M13.5 12.1C15.1 12.3 16.2 13.4 16.7 15.4" />
        </svg>
      );
    case "osint":
      return (
        <svg {...baseProps}>
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13.2 13.2L17 17" />
          <circle cx="9" cy="8.2" r="1.6" />
          <path d="M6.4 12.3C7 11.2 7.9 10.7 9 10.7C10.1 10.7 11 11.2 11.6 12.3" />
        </svg>
      );
    case "phishing":
      return (
        <svg {...baseProps}>
          <rect x="2.75" y="4.5" width="14.5" height="11" rx="1.6" />
          <path d="M3.5 5.5L10 10.5L16.5 5.5" />
        </svg>
      );
    case "qr":
      return (
        <svg {...baseProps}>
          <rect x="3" y="3" width="5.2" height="5.2" rx="0.8" />
          <rect x="11.8" y="3" width="5.2" height="5.2" rx="0.8" />
          <rect x="3" y="11.8" width="5.2" height="5.2" rx="0.8" />
          <path d="M12 12H14.5V14.5M14.5 17H17V14.5M12 16.5V17" />
        </svg>
      );
    case "malware":
      return (
        <svg {...baseProps}>
          <rect x="6.25" y="6.25" width="7.5" height="8.5" rx="3.4" />
          <path d="M10 4V6.25M3.25 9.5H6.25M13.75 9.5H16.75M3.75 13.25L6.5 12.25M16.25 13.25L13.5 12.25M4.25 6.25L6.75 7.5M15.75 6.25L13.25 7.5" />
        </svg>
      );
    case "web":
      return (
        <svg {...baseProps}>
          <path d="M10 2.75L16.25 5.25V9.8C16.25 13.5 13.6 16.1 10 17.25C6.4 16.1 3.75 13.5 3.75 9.8V5.25L10 2.75Z" />
          <path d="M7.5 10L9.2 11.7L12.75 8.1" />
        </svg>
      );
    case "os":
      return (
        <svg {...baseProps}>
          <rect x="3" y="3.5" width="14" height="5.2" rx="1.2" />
          <rect x="3" y="11.3" width="14" height="5.2" rx="1.2" />
          <circle cx="6" cy="6.1" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="6" cy="13.9" r="0.6" fill="currentColor" stroke="none" />
          <path d="M10.5 6.1H14.2M10.5 13.9H14.2" />
        </svg>
      );
    case "breach":
      return (
        <svg {...baseProps}>
          <ellipse cx="10" cy="5.2" rx="6.25" ry="2.2" />
          <path d="M3.75 5.2V14.4C3.75 15.6 6.55 16.6 10 16.6C13.45 16.6 16.25 15.6 16.25 14.4V5.2" />
          <path d="M3.75 9.8C3.75 11 6.55 12 10 12C13.45 12 16.25 11 16.25 9.8" />
        </svg>
      );
    case "ss7":
      return (
        <svg {...baseProps}>
          <circle cx="10" cy="10" r="1.5" fill="currentColor" stroke="none" />
          <path d="M6.8 6.8C5.1 8.5 5.1 11.5 6.8 13.2M13.2 6.8C14.9 8.5 14.9 11.5 13.2 13.2" />
          <path d="M4.3 4.3C1.4 7.2 1.4 12.8 4.3 15.7M15.7 4.3C18.6 7.2 18.6 12.8 15.7 15.7" />
        </svg>
      );
  }
}
