"use client";

import { getLocalStorageValue } from "./local-storage.client";

const STORAGE_KEY = "superartex-session-expiry-reminder-minutes";
const CHANGE_EVENT = "superartex-session-expiry-reminder-changed";

export const SESSION_EXPIRY_REMINDER_MINUTES = ["1", "5", "15"] as const;
export const DEFAULT_SESSION_EXPIRY_REMINDER_MINUTES = "5";

type ReminderMinutes = (typeof SESSION_EXPIRY_REMINDER_MINUTES)[number];

let localOverride: ReminderMinutes | undefined;

export function getSessionExpiryReminderMinutes(): ReminderMinutes {
  const saved = localOverride ?? getLocalStorageValue(STORAGE_KEY);
  return (
    SESSION_EXPIRY_REMINDER_MINUTES.find((minutes) => minutes === saved) ?? DEFAULT_SESSION_EXPIRY_REMINDER_MINUTES
  );
}

export function setSessionExpiryReminderMinutes(value: string) {
  const minutes = SESSION_EXPIRY_REMINDER_MINUTES.find((choice) => choice === value);
  if (minutes === undefined) return;

  try {
    window.localStorage.setItem(STORAGE_KEY, minutes);
    localOverride = undefined;
  } catch {
    localOverride = minutes;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function onSessionExpiryReminderMinutesChange(listener: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    localOverride = undefined;
    listener();
  }

  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}
