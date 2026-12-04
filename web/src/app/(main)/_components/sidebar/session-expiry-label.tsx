import { useEffect, useState } from "react";

import { formatDuration } from "date-fns";

import { DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { auth } from "@/lib/auth";

const MINUTE_MS = 60_000;

function formatTimeLeft(milliseconds: number): string {
  if (milliseconds <= 0) return "Expired";
  if (milliseconds < MINUTE_MS) return "Less than a minute left";

  const minutes = Math.round(milliseconds / MINUTE_MS);
  const hours = Math.floor(minutes / 60);
  const duration = hours < 24 ? { hours, minutes: minutes % 60 } : { days: Math.floor(hours / 24), hours: hours % 24 };
  return `${formatDuration(duration)} left`;
}

export function SessionExpiryLabel() {
  const [session, setSession] = useState<{ expiry: Date; timeLeft: string } | null>(null);

  useEffect(() => {
    let timer: number | undefined;

    function refresh() {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") return;

      const expiry = auth.getSessionExpiry();
      if (!expiry) {
        setSession(null);
        return;
      }

      const remaining = expiry.getTime() - Date.now();
      setSession({ expiry, timeLeft: formatTimeLeft(remaining) });
      if (remaining > 0) timer = window.setTimeout(refresh, Math.min(remaining, MINUTE_MS));
    }

    const unsubscribe = auth.onCrossTabSessionChange(refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  if (!session) return null;
  const { expiry, timeLeft } = session;

  return (
    <DropdownMenuLabel className="grid gap-0.5">
      <span>Sign-in expiry</span>
      <time className="text-foreground" dateTime={expiry.toISOString()}>
        {expiry.toLocaleString(undefined, {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short",
        })}
      </time>
      <span className="font-normal text-muted-foreground">{timeLeft}</span>
    </DropdownMenuLabel>
  );
}
