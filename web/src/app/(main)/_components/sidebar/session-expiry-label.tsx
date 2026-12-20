import { useEffect, useState } from "react";

import { formatDuration } from "date-fns";
import { toast } from "sonner";

import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { auth } from "@/lib/auth";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import {
  DEFAULT_SESSION_EXPIRY_REMINDER,
  getPendingSessionExpirySnooze,
  getSessionExpiryReminder,
  getSessionExpirySnooze,
  onPendingSessionExpirySnoozeChange,
  onSessionExpiryReminderChange,
  type PendingSessionExpirySnooze,
  SESSION_EXPIRY_REMINDER_OPTIONS,
  setSessionExpiryReminder,
  setSessionExpirySnooze,
} from "@/lib/session-expiry-reminder.client";
import { copyText } from "@/lib/utils";

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const TIME_ZONE_STORAGE_KEY = "superartex-session-expiry-time-zone";
const CLOCK_FORMAT_STORAGE_KEY = "superartex-session-expiry-clock-format";
const CLOCK_FORMAT_CHANGE_EVENT = "superartex-session-expiry-clock-format-changed";
let clockFormatOverride: boolean | undefined;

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
  const [showUtc, setShowUtc] = useState(false);
  const [use24HourClock, setUse24HourClock] = useState(false);
  const [reminder, setReminder] = useState<string>(DEFAULT_SESSION_EXPIRY_REMINDER);
  const [useLongSnooze, setUseLongSnooze] = useState(false);
  const [pendingSnooze, setPendingSnooze] = useState<PendingSessionExpirySnooze | null>(null);

  useEffect(() => {
    function refreshReminder() {
      setReminder(getSessionExpiryReminder());
      setUseLongSnooze(getSessionExpirySnooze() === "5");
    }

    function refreshPendingSnooze() {
      setPendingSnooze(getPendingSessionExpirySnooze());
    }
    const unsubscribe = onSessionExpiryReminderChange(refreshReminder);
    const unsubscribeSnooze = onPendingSessionExpirySnoozeChange(refreshPendingSnooze);
    refreshReminder();
    refreshPendingSnooze();
    return () => {
      unsubscribe();
      unsubscribeSnooze();
    };
  }, []);

  useEffect(() => {
    function refreshTimeZone() {
      setShowUtc(getLocalStorageValue(TIME_ZONE_STORAGE_KEY) === "utc");
    }

    function refreshClockFormat() {
      setUse24HourClock(clockFormatOverride ?? getLocalStorageValue(CLOCK_FORMAT_STORAGE_KEY) === "24");
    }

    function handleStorage(event: StorageEvent) {
      if (event.key !== TIME_ZONE_STORAGE_KEY && event.key !== CLOCK_FORMAT_STORAGE_KEY && event.key !== null) return;
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }

      if (event.key !== CLOCK_FORMAT_STORAGE_KEY) refreshTimeZone();
      if (event.key !== TIME_ZONE_STORAGE_KEY) {
        clockFormatOverride = undefined;
        refreshClockFormat();
      }
    }

    refreshTimeZone();
    refreshClockFormat();
    window.addEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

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

  function changeTimeZone(checked: boolean) {
    setShowUtc(checked);
    setLocalStorageValue(TIME_ZONE_STORAGE_KEY, checked ? "utc" : "local");
  }

  function changeClockFormat(checked: boolean) {
    try {
      window.localStorage.setItem(CLOCK_FORMAT_STORAGE_KEY, checked ? "24" : "locale");
      clockFormatOverride = undefined;
    } catch {
      clockFormatOverride = checked;
    }
    window.dispatchEvent(new Event(CLOCK_FORMAT_CHANGE_EVENT));
  }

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
            hour: use24HourClock ? "2-digit" : "numeric",
            hourCycle: use24HourClock ? "h23" : undefined,
            minute: "2-digit",
            timeZone: showUtc ? "UTC" : undefined,
            timeZoneName: "short",
          })}
        </time>
        <span className="font-normal text-muted-foreground">{timeLeft}</span>
      </DropdownMenuLabel>
      <DropdownMenuCheckboxItem
        checked={showUtc}
        onCheckedChange={changeTimeZone}
        onSelect={(event) => event.preventDefault()}
      >
        Show sign-in expiry in UTC
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem
        checked={use24HourClock}
        onCheckedChange={changeClockFormat}
        onSelect={(event) => event.preventDefault()}
      >
        Use 24-hour clock for sign-in expiry
      </DropdownMenuCheckboxItem>
      <DropdownMenuItem onSelect={(event) => void copyExpiry(event)}>Copy sign-in expiry (UTC)</DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>Sign-in reminder</DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={reminder} onValueChange={setSessionExpiryReminder}>
              {SESSION_EXPIRY_REMINDER_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {option === "off" ? "Off" : `${option} ${option === "1" ? "minute" : "minutes"} before`}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuCheckboxItem
              checked={useLongSnooze}
              onCheckedChange={(checked) => setSessionExpirySnooze(checked ? "5" : "1")}
              onSelect={(event) => event.preventDefault()}
            >
              Snooze for 5 minutes when available
            </DropdownMenuCheckboxItem>
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
      {pendingSnooze && pendingSnooze.until > Date.now() && (
        <DropdownMenuItem onSelect={pendingSnooze.resume}>Resume sign-in reminder</DropdownMenuItem>
      )}
    </>
  );
}
