"use client";

import { type ReactNode, useEffect, useState } from "react";

const RECOVERY_NOTICE_DURATION_MS = 5_000;

export function BrowserOfflineStatus({
  children,
  className,
  recovery,
}: {
  children: ReactNode;
  className?: string;
  recovery?: ReactNode;
}) {
  const [notice, setNotice] = useState<"offline" | "recovered" | null>(null);
  const announceRecovery = Boolean(recovery);

  useEffect(() => {
    let wasOffline: boolean | undefined;
    let recoveryTimer: number | undefined;

    function updateStatus() {
      const offline = navigator.onLine === false;
      if (offline === wasOffline) return;
      const showRecovery = !offline && wasOffline && announceRecovery;
      wasOffline = offline;
      window.clearTimeout(recoveryTimer);

      if (showRecovery) {
        setNotice("recovered");
        recoveryTimer = window.setTimeout(() => {
          recoveryTimer = undefined;
          setNotice(null);
        }, RECOVERY_NOTICE_DURATION_MS);
      } else {
        setNotice(offline ? "offline" : null);
      }
    }

    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    window.addEventListener("pageshow", updateStatus);
    updateStatus();

    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
      window.removeEventListener("pageshow", updateStatus);
      window.clearTimeout(recoveryTimer);
    };
  }, [announceRecovery]);

  return (
    <div role="status" className={className}>
      {notice && (notice === "offline" ? children : recovery)}
    </div>
  );
}
