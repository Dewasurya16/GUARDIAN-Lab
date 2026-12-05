"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  markGuardianPageLoaderReady,
  startGuardianPageLoader,
} from "@/components/theme/guardian-loader-script";

function RouteTransitionListener() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const prevRouteRef = useRef<string | null>(null);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith("/api/")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      startGuardianPageLoader();
    }

    function handlePopState() {
      startGuardianPageLoader();
    }

    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handlePopState);
    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  useEffect(() => {
    const changed = prevRouteRef.current !== null && prevRouteRef.current !== routeKey;
    prevRouteRef.current = routeKey;
    if (!changed) return;

    const rafId = window.requestAnimationFrame(() => {
      markGuardianPageLoaderReady();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [routeKey]);

  return null;
}

/**
 * Triggers the identical GUARDIAN WebGL powder loader on every client-side route
 * transition (internal links, browser back/forward, and programmatic redirects)
 * without duplicating shaders or mutating React-managed DOM nodes.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <RouteTransitionListener />
    </Suspense>
  );
}
