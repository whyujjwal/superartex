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
  getDismissedSessionExpiryReminder,
  getPendingSessionExpirySnooze,
  getSessionExpiryReminder,
  getSessionExpirySnooze,
  isSessionExpiryReminderPaused,
  onSessionExpiryNoticeChange,
  onSessionExpiryReminderChange,
  type PendingSessionExpirySnooze,
  SESSION_EXPIRY_REMINDER_OPTIONS,
  SESSION_EXPIRY_SNOOZE_OPTIONS,
  setSessionExpiryReminder,
  setSessionExpiryReminderPaused,
  setSessionExpirySnooze,
} from "@/lib/session-expiry-reminder.client";
import { copyText } from "@/lib/utils";

const SNOOZE_OPTION_LABELS = {
  "1": "1 minute",
  "5": "5 minutes when available",
  "final-minute": "Until the final minute",
} satisfies Record<(typeof SESSION_EXPIRY_SNOOZE_OPTIONS)[number], string>;

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
const TIME_ZONE_STORAGE_KEY = "superartex-session-expiry-time-zone";
const CLOCK_FORMAT_STORAGE_KEY = "superartex-session-expiry-clock-format";
const CLOCK_FORMAT_CHANGE_EVENT = "superartex-session-expiry-clock-format-changed";
const COUNTDOWN_ONLY_STORAGE_KEY = "superartex-session-expiry-countdown-only";
const COUNTDOWN_ONLY_CHANGE_EVENT = "superartex-session-expiry-countdown-only-changed";
const TIME_HIDDEN_STORAGE_KEY = "superartex-session-expiry-time-hidden";
const TIME_VISIBILITY_CHANGE_EVENT = "superartex-session-expiry-time-visibility-changed";
let clockFormatOverride: boolean | undefined;
let countdownOnlyOverride: boolean | undefined;
let timeHiddenOverride: boolean | undefined;
let timeHiddenInTab = false;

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

function getSavedTimeHidden() {
  return timeHiddenOverride ?? getLocalStorageValue(TIME_HIDDEN_STORAGE_KEY) === "true";
}

function moveFocusFromTimeAction(control: HTMLDivElement | null, attribute: string) {
  const focused = control?.ownerDocument.activeElement;
  if (control && focused?.hasAttribute(attribute) && focused.parentElement === control.parentElement) {
    control.focus({ preventScroll: true });
  }
}

export function SessionExpiryLabel() {
  const reminderSummaryId = useId();
  const snoozeDurationId = `${reminderSummaryId}-snooze-duration`;
  const signInDetailsId = useId();
  const expiryId = `${signInDetailsId}-expiry`;
  const timeLeftId = `${signInDetailsId}-remaining`;
  const countdownOnlyControl = useRef<HTMLDivElement>(null);
  const savedHideTimeControl = useRef<HTMLDivElement>(null);
  const hideTimeControl = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<{
    expiry: Date;
    timeLeft: string;
    pendingSnooze: PendingSessionExpirySnooze | null;
    reopenDismissedReminder: (() => void) | null;
  } | null>(null);
  const [showUtc, setShowUtc] = useState(false);
  const [use24HourClock, setUse24HourClock] = useState(false);
  const [countdownOnly, setCountdownOnly] = useState(false);
  const [savedTimeHidden, setSavedTimeHidden] = useState(false);
  const [tabTimeHidden, setTabTimeHidden] = useState(timeHiddenInTab);
  const timeHidden = savedTimeHidden || tabTimeHidden;
  const [reminder, setReminder] = useState<ReturnType<typeof getSessionExpiryReminder>>(DEFAULT_SESSION_EXPIRY_REMINDER);
  const [reminderPaused, setReminderPaused] = useState(false);
  const [snoozePreference, setSnoozePreference] = useState<ReturnType<typeof getSessionExpirySnooze>>("1");

  useEffect(() => {
    function refreshReminder() {
      setReminder(getSessionExpiryReminder());
      setReminderPaused(isSessionExpiryReminderPaused());
      setSnoozePreference(getSessionExpirySnooze());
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
      if (next && !timeHiddenInTab && !getSavedTimeHidden()) {
        moveFocusFromTimeAction(countdownOnlyControl.current, "data-expiry-timestamp-action");
      }
      setCountdownOnly(next);
    }

    function refreshTimeVisibility() {
      const saved = getSavedTimeHidden();
      if (saved || timeHiddenInTab) {
        const control = saved ? savedHideTimeControl : hideTimeControl;
        moveFocusFromTimeAction(control.current, "data-sign-in-time-action");
      }
      setSavedTimeHidden(saved);
      setTabTimeHidden(timeHiddenInTab);
    }

    function handleStorage(event: StorageEvent) {
      if (
        event.key !== null &&
        event.key !== TIME_ZONE_STORAGE_KEY &&
        event.key !== CLOCK_FORMAT_STORAGE_KEY &&
        event.key !== COUNTDOWN_ONLY_STORAGE_KEY &&
        event.key !== TIME_HIDDEN_STORAGE_KEY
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
      if (event.key === null || event.key === TIME_HIDDEN_STORAGE_KEY) {
        timeHiddenOverride = undefined;
        refreshTimeVisibility();
      }
      if (event.key === null || event.key === COUNTDOWN_ONLY_STORAGE_KEY) {
        countdownOnlyOverride = undefined;
        refreshCountdownOnly();
      }
    }

    refreshTimeZone();
    refreshClockFormat();
    refreshCountdownOnly();
    refreshTimeVisibility();

    function refreshOnPageShow() {
      refreshTimeVisibility();
      refreshCountdownOnly();
    }

    window.addEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
    window.addEventListener(COUNTDOWN_ONLY_CHANGE_EVENT, refreshCountdownOnly);
    window.addEventListener(TIME_VISIBILITY_CHANGE_EVENT, refreshTimeVisibility);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("pageshow", refreshOnPageShow);
    return () => {
      window.removeEventListener(CLOCK_FORMAT_CHANGE_EVENT, refreshClockFormat);
      window.removeEventListener(COUNTDOWN_ONLY_CHANGE_EVENT, refreshCountdownOnly);
      window.removeEventListener(TIME_VISIBILITY_CHANGE_EVENT, refreshTimeVisibility);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pageshow", refreshOnPageShow);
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
      const reopenDismissedReminder = getDismissedSessionExpiryReminder();
      setSession({ expiry, timeLeft, pendingSnooze, reopenDismissedReminder });
      if (nextUpdateIn !== undefined) {
        const snoozeTimeLeft = pendingSnooze && getSnoozeTimeLeft(pendingSnooze.until - now);
        timer = window.setTimeout(refresh, Math.min(nextUpdateIn, snoozeTimeLeft?.nextUpdateIn ?? Infinity));
      }
    }

    const unsubscribe = auth.onCrossTabSessionChange(refresh);
    const unsubscribeNotice = onSessionExpiryNoticeChange(refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      unsubscribe();
      unsubscribeNotice();
      window.clearTimeout(timer);
    };
  }, []);

  if (!session) return null;
  const { expiry, timeLeft, pendingSnooze, reopenDismissedReminder } = session;
  const timestamp = countdownOnly || timeHidden ? null : expiry.toISOString();
  const now = Date.now();
  const expired = expiry.getTime() <= now;
  const reminderEnabled = !expired && !reminderPaused && reminder !== "off";
  const activeSnooze = reminderEnabled && pendingSnooze && pendingSnooze.until > now ? pendingSnooze : null;
  const showDismissedReminder = reminderEnabled && !activeSnooze && reopenDismissedReminder;
  let reminderSummary = reminderLeadLabel(reminder);
  if (expired) reminderSummary = "Expired";
  else if (reminderPaused) reminderSummary = "Paused in this tab";
  else if (activeSnooze) {
    const snoozeTimeLeft = timeHidden ? null : getSnoozeTimeLeft(activeSnooze.until - now);
    reminderSummary = snoozeTimeLeft ? `Snoozed · ${snoozeTimeLeft.text}` : "Snoozed";
  } else if (showDismissedReminder) reminderSummary = "Dismissed";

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

  function changeSavedTimeVisibility(checked: boolean) {
    try {
      window.localStorage.setItem(TIME_HIDDEN_STORAGE_KEY, String(checked));
      timeHiddenOverride = undefined;
    } catch {
      timeHiddenOverride = checked;
      toast.warning("Sign-in time privacy was updated for this tab only.");
    }
    window.dispatchEvent(new Event(TIME_VISIBILITY_CHANGE_EVENT));
  }

  function changeTimeVisibility(checked: boolean) {
    timeHiddenInTab = checked;
    window.dispatchEvent(new Event(TIME_VISIBILITY_CHANGE_EVENT));
  }

  async function copyExpiry(event: Event, format: "timestamp" | "remaining") {
    event.preventDefault();
    const trigger = event.currentTarget;
    const copyTimestamp = format === "timestamp";
    if (
      timeHiddenInTab ||
      getSavedTimeHidden() ||
      !(trigger instanceof HTMLElement) ||
      (copyTimestamp && (!timestamp || getCountdownOnlyPreference()))
    ) {
      return;
    }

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
      {!timeHidden && (
        <>
          <DropdownMenuLabel className="grid gap-0.5">
            <span>Sign-in expiry</span>
            {timestamp && (
              <time id={expiryId} className="text-foreground" dateTime={timestamp}>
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
            <span id={timeLeftId} className="font-normal text-muted-foreground">
              {timeLeft}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuCheckboxItem
            ref={countdownOnlyControl}
            aria-describedby={timestamp ? `${expiryId} ${timeLeftId}` : timeLeftId}
            data-sign-in-time-action=""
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
                data-sign-in-time-action=""
                checked={showUtc}
                onCheckedChange={changeTimeZone}
                onSelect={(event) => event.preventDefault()}
              >
                Show sign-in expiry in UTC
              </DropdownMenuCheckboxItem>
              <DropdownMenuCheckboxItem
                data-expiry-timestamp-action=""
                data-sign-in-time-action=""
                checked={use24HourClock}
                onCheckedChange={changeClockFormat}
                onSelect={(event) => event.preventDefault()}
              >
                Use 24-hour clock for sign-in expiry
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem
                data-expiry-timestamp-action=""
                data-sign-in-time-action=""
                onSelect={(event) => void copyExpiry(event, "timestamp")}
              >
                Copy sign-in expiry (UTC)
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem
            aria-describedby={timeLeftId}
            data-sign-in-time-action=""
            onSelect={(event) => void copyExpiry(event, "remaining")}
          >
            Copy remaining sign-in time
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuCheckboxItem
        ref={savedHideTimeControl}
        aria-description="Save this setting for future visits and other tabs."
        checked={savedTimeHidden}
        onCheckedChange={changeSavedTimeVisibility}
        onSelect={(event) => event.preventDefault()}
      >
        Hide sign-in time in account menus
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem
        ref={hideTimeControl}
        aria-description={
          savedTimeHidden
            ? "Keeps this tab hidden if the saved preference is turned off."
            : "Applies to the sign-in time shown in account menus in this tab."
        }
        checked={tabTimeHidden}
        onCheckedChange={changeTimeVisibility}
        onSelect={(event) => event.preventDefault()}
      >
        Hide sign-in time until reload
      </DropdownMenuCheckboxItem>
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
            <DropdownMenuLabel id={snoozeDurationId}>Snooze duration</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              aria-labelledby={snoozeDurationId}
              value={snoozePreference}
              onValueChange={setSessionExpirySnooze}
            >
              {SESSION_EXPIRY_SNOOZE_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option} value={option} onSelect={(event) => event.preventDefault()}>
                  {SNOOZE_OPTION_LABELS[option]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuCheckboxItem
              aria-description="Applies only to this tab."
              checked={reminderPaused}
              onCheckedChange={setSessionExpiryReminderPaused}
              onSelect={(event) => event.preventDefault()}
            >
              Pause reminders until reload
            </DropdownMenuCheckboxItem>
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
      {activeSnooze && (
        <DropdownMenuItem onSelect={activeSnooze.resume}>Resume sign-in reminder</DropdownMenuItem>
      )}
      {showDismissedReminder && (
        <DropdownMenuItem onSelect={showDismissedReminder}>Show sign-in reminder again</DropdownMenuItem>
      )}
    </>
  );
}
