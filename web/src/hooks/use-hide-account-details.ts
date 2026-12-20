"use client";

import { useSyncExternalStore } from "react";

import { getLocalStorageValue } from "@/lib/local-storage.client";

const STORAGE_KEY = "superartex-hide-account-details";
const CHANGE_EVENT = "superartex-account-details-changed";
let localOverride: boolean | undefined;

function subscribe(onChange: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }

    localOverride = undefined;
    onChange();
  }

  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", handleStorage);
  window.addEventListener("pageshow", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("pageshow", onChange);
  };
}

function getSnapshot() {
  return localOverride ?? getLocalStorageValue(STORAGE_KEY) === "true";
}

function serverSnapshot() {
  return false;
}

function setHidden(hidden: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(hidden));
    localOverride = undefined;
  } catch {
    localOverride = hidden;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useHideAccountDetails() {
  return [useSyncExternalStore(subscribe, getSnapshot, serverSnapshot), setHidden] as const;
}
