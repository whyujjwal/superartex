"use client";

import { useEffect, useState } from "react";

export function AuthConnectionStatus() {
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
    <div role="status">
      {offline && (
        <p className="mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-sm">
          Your browser reports it is offline. Check your connection if sign-in or setup fails.
        </p>
      )}
    </div>
  );
}
