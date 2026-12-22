"use client";

import type { ReactNode } from "react";
import * as React from "react";

import { flushSync } from "react-dom";

import { AppSidebar } from "@/app/(main)/_components/sidebar/app-sidebar";
import { BrowserOfflineStatus } from "@/components/browser-offline-status";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { auth } from "@/lib/auth";
import { getLoginPath } from "@/lib/auth-redirects";
import { getClientCookie } from "@/lib/cookie.client";
import {
  SIDEBAR_COLLAPSIBLE_VALUES,
  SIDEBAR_VARIANT_VALUES,
  type SidebarCollapsible,
  type SidebarVariant,
} from "@/lib/preferences/layout";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { MainContent } from "./_components/main-content";
import { SessionExpiryNotice } from "./_components/session-expiry-notice";

const connectionNoticeClassName = "border-b bg-muted/50 px-4 py-2 text-muted-foreground text-xs md:px-6 lg:px-8";

// Reads a layout-critical preference from the browser cookie (falls back to the
// default during static-export prerender where document is unavailable). Kept
// fully client-side so the app can be statically exported — no Server Actions /
// next/headers.
function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof document === "undefined") return fallback;
  const value = getClientCookie(key);
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export default function Layout({ children }: Readonly<{ children: ReactNode }>) {
  // Client-side auth gate — replaces the Next proxy/middleware that static export
  // disables. No token → bounce to /login; render nothing until confirmed so no
  // protected UI (or its API calls) flashes for a logged-out visitor.
  const [authed, setAuthed] = React.useState(false);
  React.useEffect(() => {
    function currentLoginPath() {
      const { pathname, search, hash } = window.location;
      return getLoginPath(pathname + search + hash);
    }

    if (!auth.getToken()) {
      // When the client-side guard sees a logged-out state, the cookie must be cleared too: otherwise proxy.ts, going
      // by "cookie exists" alone, would bounce us from /login back to the main UI and ping-pong with this guard
      // in an infinite redirect → blank screen (triggered when cookie and localStorage disagree).
      auth.clearToken();
      window.location.href = currentLoginPath();
      return;
    }

    setAuthed(true);
    let redirecting = false;

    function redirectToLogin(destination: string) {
      if (redirecting) return;
      redirecting = true;
      flushSync(() => setAuthed(false));
      window.location.replace(destination);
    }

    function handlePageShow(event: PageTransitionEvent) {
      // A cached page keeps its rendered state and may have missed sign-out while suspended.
      if (!event.persisted || redirecting || auth.getToken()) return;
      auth.clearToken();
      redirectToLogin(currentLoginPath());
    }

    const unsubscribe = auth.onCrossTabSignOut(() => redirectToLogin("/login"));
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      unsubscribe();
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  const defaultOpen = typeof document === "undefined" ? true : getClientCookie("sidebar_state") !== "false";
  const variant = readPref<SidebarVariant>(
    "sidebar_variant",
    SIDEBAR_VARIANT_VALUES,
    PREFERENCE_DEFAULTS.sidebar_variant,
  );
  const collapsible = readPref<SidebarCollapsible>(
    "sidebar_collapsible",
    SIDEBAR_COLLAPSIBLE_VALUES,
    PREFERENCE_DEFAULTS.sidebar_collapsible,
  );

  if (!authed) return null;

  return (
    <WorkspaceSidebarProvider
      defaultOpen={defaultOpen}
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 56)",
        } as React.CSSProperties
      }
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:font-medium focus:text-primary-foreground focus:text-sm focus:outline-2 focus:outline-ring focus:outline-offset-2"
      >
        Skip to main content
      </a>
      <SessionExpiryNotice />
      <AppSidebar variant={variant} collapsible={collapsible} />
      <SidebarInset
        id="main-content"
        tabIndex={-1}
        className={cn(
          "[html:is([data-content-layout=centered],[data-content-layout=narrow])_&>*]:mx-auto",
          "[html:is([data-content-layout=centered],[data-content-layout=narrow])_&>*]:w-full",
          "[html[data-content-layout=centered]_&>*]:max-w-screen-2xl",
          "[html[data-content-layout=narrow]_&>*]:max-w-5xl",
          "peer-data-[variant=inset]:border",
          "[--dashboard-header-height:--spacing(14)]",
          "min-w-0 overflow-x-clip",
        )}
      >
        <BrowserOfflineStatus
          className="shrink-0 print:hidden"
          recovery={<p className={connectionNoticeClassName}>Your browser reports it is back online.</p>}
        >
          <p className={connectionNoticeClassName}>Your browser reports it is offline. Live data may be unavailable.</p>
        </BrowserOfflineStatus>
        <MainContent>{children}</MainContent>
      </SidebarInset>
    </WorkspaceSidebarProvider>
  );
}

function WorkspaceSidebarProvider(props: React.ComponentProps<typeof SidebarProvider>) {
  const shortcutsEnabled = usePreferencesStore((state) => state.workspaceShortcutsEnabled);
  return <SidebarProvider {...props} keyboardShortcutEnabled={shortcutsEnabled} />;
}
