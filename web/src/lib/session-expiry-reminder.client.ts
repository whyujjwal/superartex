"use client";

import { getLocalStorageValue } from "./local-storage.client";

const STORAGE_KEY = "superartex-session-expiry-reminder-minutes";
const CHANGE_EVENT = "superartex-session-expiry-reminder-changed";

export const SESSION_EXPIRY_REMINDER_OPTIONS = ["1", "5", "15", "30", "off"] as const;
export const DEFAULT_SESSION_EXPIRY_REMINDER = "5";

type ReminderOption = (typeof SESSION_EXPIRY_REMINDER_OPTIONS)[number];

let localOverride: ReminderOption | undefined;

export function getSessionExpiryReminder(): ReminderOption {
  const saved = localOverride ?? getLocalStorageValue(STORAGE_KEY);
  return SESSION_EXPIRY_REMINDER_OPTIONS.find((option) => option === saved) ?? DEFAULT_SESSION_EXPIRY_REMINDER;
}

export function setSessionExpiryReminder(value: string) {
  const option = SESSION_EXPIRY_REMINDER_OPTIONS.find((choice) => choice === value);
  if (option === undefined) return;

  try {
    window.localStorage.setItem(STORAGE_KEY, option);
    localOverride = undefined;
  } catch {
    localOverride = option;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function onSessionExpiryReminderChange(listener: () => void) {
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
