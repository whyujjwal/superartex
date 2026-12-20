import { useEffect } from "react";

import { toast } from "sonner";

import { auth } from "@/lib/auth";
import { getSessionExpiryReminder, onSessionExpiryReminderChange } from "@/lib/session-expiry-reminder.client";

const MINUTE_MS = 60_000;
const WARNING_TITLE = "Your sign-in will expire soon";
const WARNING_DESCRIPTION = "Finish any unsaved changes before signing in again.";
const SNOOZE_DURATION_MS = 60_000;
const MIN_SNOOZE_REMAINING_MS = SNOOZE_DURATION_MS + 60_000;
const MAX_TIMEOUT_MS = 2_147_483_647;

export function SessionExpiryNotice() {
  useEffect(() => {
    let token: string | null = null;
    let warned = false;
    let snoozeUntil = 0;
    let warningId: ReturnType<typeof toast.warning> | undefined;
    let timer: number | undefined;

    function clearWarning() {
      if (warningId !== undefined) toast.dismiss(warningId);
      warningId = undefined;
    }

    function showWarning(remaining: number) {
      const id = toast.warning(WARNING_TITLE, {
        description: WARNING_DESCRIPTION,
        duration: Infinity,
        closeButton: true,
        onDismiss(dismissed) {
          if (warningId === dismissed.id) warningId = undefined;
        },
        action:
          remaining >= MIN_SNOOZE_REMAINING_MS
            ? {
                label: "Snooze 1 minute",
                onClick(event) {
                  if (event.defaultPrevented) return;
                  if (warningId !== id || auth.getToken() !== token) {
                    event.preventDefault();
                    return;
                  }

                  const now = Date.now();
                  const expiry = auth.getSessionExpiry()?.getTime() ?? now;
                  if (expiry - now < MIN_SNOOZE_REMAINING_MS) {
                    event.preventDefault();
                    if (expiry > now) {
                      toast.warning(WARNING_TITLE, {
                        id,
                        description: `${WARNING_DESCRIPTION} Your sign-in expires too soon to snooze.`,
                      });
                    }
                    return;
                  }

                  // Sonner closes the current warning after a successful action.
                  warningId = undefined;
                  warned = false;
                  snoozeUntil = now + SNOOZE_DURATION_MS;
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
      if (reminder === "off") {
        clearWarning();
        warned = false;
        snoozeUntil = 0;
        return;
      }

      const currentToken = auth.getToken();
      if (token !== currentToken) {
        clearWarning();
        token = currentToken;
        warned = false;
        snoozeUntil = 0;
      }

      const now = Date.now();
      const expiry = auth.getSessionExpiry()?.getTime() ?? now;
      const remaining = expiry - now;
      if (remaining <= 0) {
        clearWarning();
        warned = true;
        snoozeUntil = 0;
        return;
      }
      const warningAt = Math.max(expiry - Number(reminder) * MINUTE_MS, snoozeUntil);
      if (warningId !== undefined && now < warningAt) {
        clearWarning();
        warned = false;
      }
      if (document.visibilityState === "hidden") return;

      if (!warned && now >= warningAt) {
        warned = true;
        snoozeUntil = 0;
        showWarning(remaining);
      }

      const delay = warned ? remaining : warningAt - now;
      timer = window.setTimeout(checkExpiry, Math.min(delay, remaining, MAX_TIMEOUT_MS));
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
    };
  }, []);

  return null;
}
