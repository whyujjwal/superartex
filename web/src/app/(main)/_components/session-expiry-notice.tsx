import { useEffect } from "react";

import { toast } from "sonner";

import { auth } from "@/lib/auth";
import {
  getDismissedSessionExpiryReminder,
  getPendingSessionExpirySnooze,
  getSessionExpiryReminder,
  getSessionExpirySnooze,
  isSessionExpiryReminderPaused,
  onSessionExpiryReminderChange,
  type PendingSessionExpirySnooze,
  setDismissedSessionExpiryReminder,
  setPendingSessionExpirySnooze,
  setSessionExpiryReminderPaused,
} from "@/lib/session-expiry-reminder.client";

const MINUTE_MS = 60_000;
const WARNING_CLASS = "sign-in-expiry-warning";
const WARNING_TITLE = "Your sign-in will expire soon";
const WARNING_DESCRIPTION = "Finish any unsaved changes before signing in again.";
const MAX_TIMEOUT_MS = 2_147_483_647;

type SnoozeOption = ReturnType<typeof getSessionExpirySnooze>;

const SNOOZE_ACTION_LABELS: Record<SnoozeOption, string> = {
  "1": "Snooze 1 minute",
  "5": "Snooze 5 minutes",
  "final-minute": "Snooze until the final minute",
};

function snoozeThreshold(option: SnoozeOption) {
  return (option === "5" ? 6 : 2) * MINUTE_MS;
}

function getAvailableSnooze(remaining: number, preferred: SnoozeOption): SnoozeOption | undefined {
  if (remaining >= snoozeThreshold(preferred)) return preferred;
  if (remaining >= snoozeThreshold("1")) return "1";
}

function focusWarningCloseButton() {
  const focused = document.activeElement;
  if (!focused?.hasAttribute("data-action")) return;
  focused
    .closest(`.${WARNING_CLASS}`)
    ?.querySelector<HTMLButtonElement>("[data-close-button]")
    ?.focus({ preventScroll: true });
}

export function SessionExpiryNotice() {
  useEffect(() => {
    let token: string | null = null;
    let warned = false;
    let pendingSnooze: PendingSessionExpirySnooze | null = null;
    let reopenDismissedWarning: (() => void) | null = null;
    let warningId: ReturnType<typeof toast.warning> | undefined;
    let warningPreference: SnoozeOption | undefined;
    let warningSnooze: SnoozeOption | undefined;
    let timer: number | undefined;

    function clearDismissedWarning() {
      if (reopenDismissedWarning && getDismissedSessionExpiryReminder() === reopenDismissedWarning) {
        setDismissedSessionExpiryReminder(null);
      }
      reopenDismissedWarning = null;
    }

    function clearWarning() {
      const id = warningId;
      warningId = undefined;
      if (id !== undefined) toast.dismiss(id);
      clearDismissedWarning();
    }

    function clearSnooze() {
      if (pendingSnooze && getPendingSessionExpirySnooze() === pendingSnooze) {
        setPendingSessionExpirySnooze(null);
      }
      pendingSnooze = null;
    }

    function snoozeWarning(until: number) {
      const pending = {
        until,
        resume() {
          if (pendingSnooze !== pending || auth.getToken() !== token) return;
          clearSnooze();
          checkExpiry();
        },
      };
      pendingSnooze = pending;
      setPendingSessionExpirySnooze(pending);
    }

    function showWarning(shownSnooze: SnoozeOption | undefined, preferred: SnoozeOption) {
      if (warningId !== undefined && warningSnooze && !shownSnooze) focusWarningCloseButton();
      warningPreference = preferred;
      warningSnooze = shownSnooze;

      const id = toast.warning(WARNING_TITLE, {
        id: warningId,
        classNames: { toast: WARNING_CLASS, content: "min-w-[75%] flex-1" },
        style: { flexWrap: "wrap" },
        actionButtonStyle: { marginInlineStart: 0 },
        description: shownSnooze
          ? WARNING_DESCRIPTION
          : `${WARNING_DESCRIPTION} Your sign-in expires too soon to snooze.`,
        duration: Infinity,
        closeButton: true,
        onDismiss(dismissed) {
          if (warningId !== dismissed.id) return;
          warningId = undefined;
          const reopen = () => {
            if (reopenDismissedWarning !== reopen || auth.getToken() !== token) return;
            clearDismissedWarning();
            warned = false;
            checkExpiry();
          };
          reopenDismissedWarning = reopen;
          setDismissedSessionExpiryReminder(reopen);
        },
        cancel: {
          label: "Pause until reload",
          onClick(event) {
            if (event.defaultPrevented || warningId !== id || auth.getToken() !== token) return;
            const expiry = auth.getSessionExpiry()?.getTime();
            if (expiry === undefined || expiry <= Date.now()) return;

            // Sonner closes the warning after activating its secondary button.
            warningId = undefined;
            setSessionExpiryReminderPaused(true);
          },
        },
        action: shownSnooze
          ? {
              label: SNOOZE_ACTION_LABELS[shownSnooze],
              onClick(event) {
                if (event.defaultPrevented) return;
                if (
                  warningId !== id ||
                  warningSnooze !== shownSnooze ||
                  getSessionExpirySnooze() !== preferred ||
                  auth.getToken() !== token
                ) {
                  event.preventDefault();
                  return;
                }

                const now = Date.now();
                const expiry = auth.getSessionExpiry()?.getTime() ?? now;
                if (expiry - now < snoozeThreshold(shownSnooze)) {
                  event.preventDefault();
                  checkExpiry();
                  return;
                }

                // Sonner closes the current warning after a successful action.
                warningId = undefined;
                warned = false;
                snoozeWarning(
                  shownSnooze === "final-minute" ? expiry - MINUTE_MS : now + Number(shownSnooze) * MINUTE_MS,
                );
                checkExpiry();
              },
            }
          : undefined,
      });
      warningId = id;
    }

    function checkExpiry() {
      window.clearTimeout(timer);
      const reminder = getSessionExpiryReminder();
      if (reminder === "off" || isSessionExpiryReminderPaused()) {
        clearWarning();
        warned = false;
        clearSnooze();
        return;
      }

      const currentToken = auth.getToken();
      if (token !== currentToken) {
        clearWarning();
        token = currentToken;
        warned = false;
        clearSnooze();
      }

      const now = Date.now();
      const expiry = auth.getSessionExpiry()?.getTime() ?? now;
      const remaining = expiry - now;
      if (remaining <= 0) {
        clearWarning();
        warned = true;
        clearSnooze();
        return;
      }
      if (pendingSnooze && now >= pendingSnooze.until) clearSnooze();
      const warningAt = Math.max(expiry - Number(reminder) * MINUTE_MS, pendingSnooze?.until ?? 0);
      if (now < warningAt) {
        if (warningId !== undefined) {
          clearWarning();
          warned = false;
        } else {
          clearDismissedWarning();
        }
      }
      if (document.visibilityState === "hidden") return;

      const preferredSnooze = getSessionExpirySnooze();
      const availableSnooze = getAvailableSnooze(remaining, preferredSnooze);
      if (!warned && now >= warningAt) {
        warned = true;
        showWarning(availableSnooze, preferredSnooze);
      } else if (
        warningId !== undefined &&
        (warningPreference !== preferredSnooze || warningSnooze !== availableSnooze)
      ) {
        showWarning(availableSnooze, preferredSnooze);
      }

      const delay = warned ? remaining : warningAt - now;
      const snoozeDelay = pendingSnooze ? pendingSnooze.until - now : remaining;
      // A snooze is still valid exactly at its threshold.
      const actionDelay =
        warningId !== undefined && availableSnooze ? remaining - snoozeThreshold(availableSnooze) + 1 : remaining;
      timer = window.setTimeout(checkExpiry, Math.min(delay, snoozeDelay, actionDelay, remaining, MAX_TIMEOUT_MS));
    }

    const unsubscribe = auth.onCrossTabSessionChange(checkExpiry);
    const unsubscribeReminder = onSessionExpiryReminderChange(checkExpiry);
    document.addEventListener("visibilitychange", checkExpiry);
    window.addEventListener("pageshow", checkExpiry);
    // Cancel the pending check if React replays this effect before the first warning can open.
    timer = window.setTimeout(checkExpiry, 0);
    return () => {
      unsubscribe();
      unsubscribeReminder();
      document.removeEventListener("visibilitychange", checkExpiry);
      window.removeEventListener("pageshow", checkExpiry);
      window.clearTimeout(timer);
      clearWarning();
      clearSnooze();
    };
  }, []);

  return null;
}
