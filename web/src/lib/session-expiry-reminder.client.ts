"use client";

import { getLocalStorageValue } from "./local-storage.client";

const STORAGE_KEY = "superartex-session-expiry-reminder-minutes";
const SNOOZE_STORAGE_KEY = "superartex-session-expiry-snooze-minutes";
const CHANGE_EVENT = "superartex-session-expiry-reminder-changed";
const NOTICE_CHANGE_EVENT = "superartex-session-expiry-notice-changed";

export const SESSION_EXPIRY_REMINDER_OPTIONS = ["1", "5", "15", "30", "off"] as const;
export const DEFAULT_SESSION_EXPIRY_REMINDER = "5";
export const SESSION_EXPIRY_SNOOZE_OPTIONS = ["1", "5", "final-minute"] as const;

type ReminderOption = (typeof SESSION_EXPIRY_REMINDER_OPTIONS)[number];
type SnoozeOption = (typeof SESSION_EXPIRY_SNOOZE_OPTIONS)[number];
export type PendingSessionExpirySnooze = { until: number; resume: () => void };

let localOverride: ReminderOption | undefined;
let snoozeOverride: SnoozeOption | undefined;
let reminderPaused = false;
let pendingSnooze: PendingSessionExpirySnooze | null = null;
let reopenDismissedReminder: (() => void) | null = null;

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

export function isSessionExpiryReminderPaused() {
  return reminderPaused;
}

export function setSessionExpiryReminderPaused(paused: boolean) {
  if (reminderPaused === paused) return;
  reminderPaused = paused;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getSessionExpirySnooze(): SnoozeOption {
  const saved = snoozeOverride ?? getLocalStorageValue(SNOOZE_STORAGE_KEY);
  return SESSION_EXPIRY_SNOOZE_OPTIONS.find((option) => option === saved) ?? "1";
}

export function setSessionExpirySnooze(value: string) {
  const option = SESSION_EXPIRY_SNOOZE_OPTIONS.find((choice) => choice === value);
  if (option === undefined) return;

  try {
    window.localStorage.setItem(SNOOZE_STORAGE_KEY, option);
    snoozeOverride = undefined;
  } catch {
    snoozeOverride = option;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getPendingSessionExpirySnooze() {
  return pendingSnooze;
}

export function setPendingSessionExpirySnooze(next: PendingSessionExpirySnooze | null) {
  if (next === pendingSnooze) return;
  pendingSnooze = next;
  window.dispatchEvent(new Event(NOTICE_CHANGE_EVENT));
}

export function getDismissedSessionExpiryReminder() {
  return reopenDismissedReminder;
}

export function setDismissedSessionExpiryReminder(reopen: (() => void) | null) {
  if (reopenDismissedReminder === reopen) return;
  reopenDismissedReminder = reopen;
  window.dispatchEvent(new Event(NOTICE_CHANGE_EVENT));
}

export function onSessionExpiryNoticeChange(listener: () => void) {
  window.addEventListener(NOTICE_CHANGE_EVENT, listener);
  return () => window.removeEventListener(NOTICE_CHANGE_EVENT, listener);
}

export function onSessionExpiryReminderChange(listener: () => void) {
  function handleStorage(event: StorageEvent) {
    const { key } = event;
    if (key !== STORAGE_KEY && key !== SNOOZE_STORAGE_KEY && key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    if (key === STORAGE_KEY || key === null) localOverride = undefined;
    if (key === SNOOZE_STORAGE_KEY || key === null) snoozeOverride = undefined;
    listener();
  }

  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}
