"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";

import { toast } from "sonner";

import { getLocalStorageValue } from "@/lib/local-storage.client";

const STORAGE_KEY = "superartex-hide-account-details";
const CHANGE_EVENT = "superartex-account-details-changed";
const SAVE_FEEDBACK_ID = "account-details-privacy-save";
let localOverride: boolean | undefined;
let hiddenUntilReload = false;

function subscribe(onChange: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }

    if (getSaveFailed()) toast.dismiss(SAVE_FEEDBACK_ID);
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

function getSavedHidden() {
  return localOverride ?? getLocalStorageValue(STORAGE_KEY) === "true";
}

function getSaveFailed() {
  return localOverride !== undefined;
}

function getHiddenUntilReload() {
  return hiddenUntilReload;
}

function serverSnapshot() {
  return false;
}

function setSavedHidden(hidden: boolean) {
  const hadSaveFailure = getSaveFailed();
  try {
    window.localStorage.setItem(STORAGE_KEY, String(hidden));
    localOverride = undefined;
  } catch {
    localOverride = hidden;
    toast.warning("Account privacy changed until this tab reloads.", { id: SAVE_FEEDBACK_ID });
  }
  const saved = !getSaveFailed();
  if (saved && hadSaveFailure) toast.success("Account privacy saved.", { id: SAVE_FEEDBACK_ID });
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return saved;
}

function setHiddenUntilReload(hidden: boolean) {
  hiddenUntilReload = hidden;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useHideAccountDetails() {
  const savedHidden = useSyncExternalStore(subscribe, getSavedHidden, serverSnapshot);
  const temporarilyHidden = useSyncExternalStore(subscribe, getHiddenUntilReload, serverSnapshot);
  const saveFailed = useSyncExternalStore(subscribe, getSaveFailed, serverSnapshot);
  const savedPrivacyRef = useRef<HTMLDivElement>(null);
  const retryControl = useRef<HTMLDivElement>(null);
  const closingAfterRetry = useRef(false);

  const retryControlRef = useCallback((node: HTMLDivElement | null) => {
    const previous = retryControl.current;
    // An external save can remove a focused retry item without closing its menu.
    if (!node && !getSaveFailed() && !closingAfterRetry.current && previous?.ownerDocument.activeElement === previous) {
      savedPrivacyRef.current?.focus({ preventScroll: true });
    }
    retryControl.current = node;
    if (!node) closingAfterRetry.current = false;
  }, []);

  function retrySaving(event: Event) {
    closingAfterRetry.current = true;
    if (setSavedHidden(getSavedHidden())) return;
    closingAfterRetry.current = false;
    event.preventDefault();
  }

  return {
    hidden: savedHidden || temporarilyHidden,
    savedHidden,
    temporarilyHidden,
    saveFailed,
    savedPrivacyRef,
    retryControlRef,
    retrySaving,
    setSavedHidden,
    setHiddenUntilReload,
  };
}
