import { useEffect, useState } from "react";

import { formatDuration } from "date-fns";
import { toast } from "sonner";

import { DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { auth } from "@/lib/auth";
import { copyText } from "@/lib/utils";

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;

function getTimeLeft(milliseconds: number): { text: string; nextUpdateIn?: number } {
  if (milliseconds <= 0) return { text: "Expired" };
  if (milliseconds <= MINUTE_MS) {
    const seconds = Math.ceil(milliseconds / SECOND_MS);
    return {
      text: `${formatDuration({ seconds })} left`,
      nextUpdateIn: milliseconds - (seconds - 1) * SECOND_MS,
    };
  }

  const minutes = Math.round(milliseconds / MINUTE_MS);
  const hours = Math.floor(minutes / 60);
  const duration = hours < 24 ? { hours, minutes: minutes % 60 } : { days: Math.floor(hours / 24), hours: hours % 24 };
  // The rounded label is unchanged at the halfway point. Refresh one millisecond after it.
  const lowerBoundary = ((hours < 24 ? minutes : hours * 60) - 0.5) * MINUTE_MS;
  return {
    text: `${formatDuration(duration)} left`,
    nextUpdateIn: Math.min(milliseconds - lowerBoundary + 1, milliseconds - MINUTE_MS, MINUTE_MS),
  };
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
      const { text: timeLeft, nextUpdateIn } = getTimeLeft(remaining);
      setSession({ expiry, timeLeft });
      if (nextUpdateIn !== undefined) timer = window.setTimeout(refresh, nextUpdateIn);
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
  const timestamp = expiry.toISOString();

  async function copyExpiry(event: Event) {
    event.preventDefault();
    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)) return;

    try {
      const currentTimestamp = auth.getSessionExpiry()?.toISOString();
      if (currentTimestamp === timestamp && (await copyText(timestamp, trigger))) {
        toast.success("Sign-in expiry copied.");
        return;
      }
    } catch {
      // A failed session read or clipboard write gets the same feedback.
    }
    toast.error("Could not copy sign-in expiry.");
  }

  return (
    <>
      <DropdownMenuLabel className="grid gap-0.5">
        <span>Sign-in expiry</span>
        <time className="text-foreground" dateTime={timestamp}>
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
      <DropdownMenuItem onSelect={(event) => void copyExpiry(event)}>Copy sign-in expiry (UTC)</DropdownMenuItem>
    </>
  );
}
