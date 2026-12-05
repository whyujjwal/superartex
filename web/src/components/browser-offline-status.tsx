"use client";

import { type ReactNode, useEffect, useState } from "react";

export function BrowserOfflineStatus({ children, className }: { children: ReactNode; className?: string }) {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    function updateStatus() {
      setOffline(navigator.onLine === false);
    }

    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    window.addEventListener("pageshow", updateStatus);
    updateStatus();

    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
      window.removeEventListener("pageshow", updateStatus);
    };
  }, []);

  return (
    <div role="status" className={className}>
      {offline && children}
    </div>
  );
}
