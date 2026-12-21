import { useEffect, useId, useRef, useState } from "react";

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
const COUNTDOWN_ONLY_STORAGE_KEY = "superartex-session-expiry-countdown-only";
const COUNTDOWN_ONLY_CHANGE_EVENT = "superartex-session-expiry-countdown-only-changed";
let clockFormatOverride: boolean | undefined;
let countdownOnlyOverride: boolean | undefined;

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

function getSnoozeTimeLeft(milliseconds: number) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  if (milliseconds < MINUTE_MS) return { text: "under 1 min", nextUpdateIn: milliseconds };

  const minutes = Math.ceil(milliseconds / MINUTE_MS);
  return {
    text: `${minutes} min left`,
    nextUpdateIn: minutes === 1 ? 1 : milliseconds - (minutes - 1) * MINUTE_MS,
  };
}

function reminderLeadLabel(option: ReturnType<typeof getSessionExpiryReminder>) {
  return option === "off" ? "Off" : `${option} ${option === "1" ? "minute" : "minutes"} before`;
}

function getCountdownOnlyPreference() {
  return countdownOnlyOverride ?? getLocalStorageValue(COUNTDOWN_ONLY_STORAGE_KEY) === "true";
}

export function SessionExpiryLabel() {
  const reminderSummaryId = useId();
  const countdownOnlyControl = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<{
    expiry: Date;
    timeLeft: string;
    pendingSnooze: PendingSessionExpirySnooze | null;
  } | null>(null);
  const [showUtc, setShowUtc] = useState(false);
  const [use24HourClock, setUse24HourClock] = useState(false);
  const [countdownOnly, setCountdownOnly] = useState(false);
  const [reminder, setReminder] = useState<ReturnType<typeof getSessionExpiryReminder>>(DEFAULT_SESSION_EXPIRY_REMINDER);
  const [useLongSnooze, setUseLongSnooze] = useState(false);

  useEffect(() => {
    function refreshReminder() {
      setReminder(getSessionExpiryReminder());
      setUseLongSnooze(getSessionExpirySnooze() === "5");
    }

    const unsubscribe = onSessionExpiryReminderChange(refreshReminder);
    refreshReminder();
    return unsubscribe;
  }, []);

  useEffect(() => {
    function refreshTimeZone() {
      setShowUtc(getLocalStorageValue(TIME_ZONE_STORAGE_KEY) === "utc");
    }

    function refreshClockFormat() {
      setUse24HourClock(clockFormatOverride ?? getLocalStorageValue(CLOCK_FORMAT_STORAGE_KEY) === "24");
    }

    function refreshCountdownOnly() {
      const next = getCountdownOnlyPreference();
      const control = countdownOnlyControl.current;
      const focused = control?.ownerDocument.activeElement;
      if (
        next &&
        control &&
        focused?.hasAttribute("data-expiry-timestamp-action") &&
        focused.parentElement === control.parentElement
      ) {
        control.focus({ preventScroll: true });
      }
      setCountdownOnly(next);
    }

    function handleStorage(event: StorageEvent) {
      if (
        event.key !== null &&
        event.key !== TIME_ZONE_STORAGE_KEY &&
        event.key !== CLOCK_FORMAT_STORAGE_KEY &&
        event.key !== COUNTDOWN_ONLY_STORAGE_KEY
      ) {
        return;
      }
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }

      if (event.key === null || event.key === TIME_ZONE_STORAGE_KEY) refreshTimeZone();
      if (event.key === null || event.key === CLOCK_FORMAT_STORAGE_KEY) {
        clockFormatOverride = undefined;
        refreshClockFormat();
      }
      if (event.key === null || event.key === COUNTDOWN_ONLY_STORAGE_KEY) {
        countdownOnlyOverride = undefined;
        refreshCountdownOnly();
      }
    }

    refreshTimeZone();
    refreshClockFormat();
    refreshCountdownOnly();
    window.addEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
    window.addEventListener(COUNTDOWN_ONLY_CHANGE_EVENT, refreshCountdownOnly);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("pageshow", refreshCountdownOnly);
    return () => {
      window.removeEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
      window.removeEventListener(COUNTDOWN_ONLY_CHANGE_EVENT, refreshCountdownOnly);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pageshow", refreshCountdownOnly);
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

      const now = Date.now();
      const { text: timeLeft, nextUpdateIn } = getTimeLeft(expiry.getTime() - now);
      const pendingSnooze = getPendingSessionExpirySnooze();
      setSession({ expiry, timeLeft, pendingSnooze });
      if (nextUpdateIn !== undefined) {
        const snoozeTimeLeft = pendingSnooze && getSnoozeTimeLeft(pendingSnooze.until - now);
        timer = window.setTimeout(refresh, Math.min(nextUpdateIn, snoozeTimeLeft?.nextUpdateIn ?? Infinity));
      }
    }

    const unsubscribe = auth.onCrossTabSessionChange(refresh);
    const unsubscribeSnooze = onPendingSessionExpirySnoozeChange(refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      unsubscribe();
      unsubscribeSnooze();
      window.clearTimeout(timer);
    };
  }, []);

  if (!session) return null;
  const { expiry, timeLeft, pendingSnooze } = session;
  const timestamp = countdownOnly ? null : expiry.toISOString();
  const now = Date.now();
  const expired = expiry.getTime() <= now;
  const activeSnooze =
    !expired && reminder !== "off" && pendingSnooze && pendingSnooze.until > now ? pendingSnooze : null;
  let reminderSummary = reminderLeadLabel(reminder);
  if (expired) reminderSummary = "Expired";
  else if (activeSnooze) {
    const snoozeTimeLeft = getSnoozeTimeLeft(activeSnooze.until - now);
    reminderSummary = snoozeTimeLeft ? `Snoozed · ${snoozeTimeLeft.text}` : "Snoozed";
  }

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

  function changeCountdownOnly(checked: boolean) {
    try {
      window.localStorage.setItem(COUNTDOWN_ONLY_STORAGE_KEY, String(checked));
      countdownOnlyOverride = undefined;
    } catch {
      countdownOnlyOverride = checked;
    }
    window.dispatchEvent(new Event(COUNTDOWN_ONLY_CHANGE_EVENT));
  }

  async function copyExpiry(event: Event, format: "timestamp" | "remaining") {
    event.preventDefault();
    const trigger = event.currentTarget;
    const copyTimestamp = format === "timestamp";
    if (!(trigger instanceof HTMLElement) || (copyTimestamp && (!timestamp || getCountdownOnlyPreference()))) return;

    try {
      const currentExpiry = auth.getSessionExpiry()?.getTime();
      if (currentExpiry === expiry.getTime()) {
        const text = copyTimestamp ? timestamp : getTimeLeft(currentExpiry - Date.now()).text;
        if (text && (await copyText(text, trigger))) {
          toast.success(copyTimestamp ? "Sign-in expiry copied." : "Remaining sign-in time copied.");
          return;
        }
      }
    } catch {
      // A failed session read or clipboard write gets the same feedback.
    }
    toast.error(copyTimestamp ? "Could not copy sign-in expiry." : "Could not copy remaining sign-in time.");
  }

  return (
    <>
      <DropdownMenuLabel className="grid gap-0.5">
        <span>Sign-in expiry</span>
        {timestamp && (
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
        )}
        <span className="font-normal text-muted-foreground">{timeLeft}</span>
      </DropdownMenuLabel>
      <DropdownMenuCheckboxItem
        ref={countdownOnlyControl}
        checked={countdownOnly}
        onCheckedChange={changeCountdownOnly}
        onSelect={(event) => event.preventDefault()}
      >
        Show sign-in countdown only
      </DropdownMenuCheckboxItem>
      {!countdownOnly && (
        <>
          <DropdownMenuCheckboxItem
            data-expiry-timestamp-action=""
            checked={showUtc}
            onCheckedChange={changeTimeZone}
            onSelect={(event) => event.preventDefault()}
          >
            Show sign-in expiry in UTC
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            data-expiry-timestamp-action=""
            checked={use24HourClock}
            onCheckedChange={changeClockFormat}
            onSelect={(event) => event.preventDefault()}
          >
            Use 24-hour clock for sign-in expiry
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem data-expiry-timestamp-action="" onSelect={(event) => void copyExpiry(event, "timestamp")}>
            Copy sign-in expiry (UTC)
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuItem onSelect={(event) => void copyExpiry(event, "remaining")}>
        Copy remaining sign-in time
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          aria-label="Sign-in reminder"
          aria-describedby={reminderSummaryId}
          textValue="Sign-in reminder"
        >
          <span className="min-w-0 flex-1">Sign-in reminder</span>
          <span id={reminderSummaryId} className="max-w-[50%] shrink-0 text-right text-muted-foreground text-xs">
            {reminderSummary}
          </span>
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={reminder} onValueChange={setSessionExpiryReminder}>
              {SESSION_EXPIRY_REMINDER_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {reminderLeadLabel(option)}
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
      {activeSnooze && (
        <DropdownMenuItem onSelect={activeSnooze.resume}>Resume sign-in reminder</DropdownMenuItem>
      )}
    </>
  );
}
