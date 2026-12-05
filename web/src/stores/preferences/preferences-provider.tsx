"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { type StoreApi, useStore } from "zustand";

import { type FontKey, fontRegistry } from "@/lib/fonts/registry";
import {
  CONTENT_LAYOUT_VALUES,
  FOCUS_OUTLINE_VALUES,
  MOTION_VALUES,
  NAVBAR_STYLE_VALUES,
  SIDEBAR_COLLAPSIBLE_VALUES,
  SIDEBAR_VARIANT_VALUES,
  UI_SCALE_VALUES,
} from "@/lib/preferences/layout";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { THEME_MODE_VALUES, THEME_PRESET_VALUES } from "@/lib/preferences/theme";
import { applyThemeMode, subscribeToSystemTheme } from "@/lib/preferences/theme-utils";
import { SINGLE_KEY_SHORTCUTS_STORAGE_KEY, WORKSPACE_SHORTCUTS_STORAGE_KEY } from "@/lib/workspace-shortcuts";

import { createPreferencesStore, type PreferencesState } from "./preferences-store";

const PreferencesStoreContext = createContext<StoreApi<PreferencesState> | null>(null);

const FONT_VALUES = Object.keys(fontRegistry) as FontKey[];

function getSafeValue<T extends string>(raw: string | null, allowed: readonly T[]): T | undefined {
  if (!raw) return undefined;
  return allowed.includes(raw as T) ? (raw as T) : undefined;
}

function readShortcutPreferences(expectedStorageArea?: Storage) {
  try {
    const storage = window.localStorage;
    if (expectedStorageArea !== undefined && expectedStorageArea !== storage) return undefined;
    return {
      workspaceShortcutsEnabled: storage.getItem(WORKSPACE_SHORTCUTS_STORAGE_KEY) !== "off",
      singleKeyShortcutsEnabled: storage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY) !== "off",
    };
  } catch {
    // An unavailable store leaves the current shortcut choices in place.
    return undefined;
  }
}

function readDomState(): Partial<PreferencesState> {
  const root = document.documentElement;

  const themeModeAttr = getSafeValue(root.getAttribute("data-theme-mode"), THEME_MODE_VALUES);
  const resolvedMode = root.classList.contains("dark") ? "dark" : "light";

  return {
    themeMode: themeModeAttr ?? resolvedMode,
    resolvedThemeMode: resolvedMode,
    themePreset: getSafeValue(root.getAttribute("data-theme-preset"), THEME_PRESET_VALUES),
    font: getSafeValue(root.getAttribute("data-font"), FONT_VALUES),
    uiScale: getSafeValue(root.getAttribute("data-ui-scale"), UI_SCALE_VALUES) ?? PREFERENCE_DEFAULTS.ui_scale,
    motion: getSafeValue(root.getAttribute("data-motion"), MOTION_VALUES) ?? PREFERENCE_DEFAULTS.motion,
    focusOutline:
      getSafeValue(root.getAttribute("data-focus-outline"), FOCUS_OUTLINE_VALUES) ?? PREFERENCE_DEFAULTS.focus_outline,
    contentLayout: getSafeValue(root.getAttribute("data-content-layout"), CONTENT_LAYOUT_VALUES),
    navbarStyle: getSafeValue(root.getAttribute("data-navbar-style"), NAVBAR_STYLE_VALUES),
    sidebarVariant: getSafeValue(root.getAttribute("data-sidebar-variant"), SIDEBAR_VARIANT_VALUES),
    sidebarCollapsible: getSafeValue(root.getAttribute("data-sidebar-collapsible"), SIDEBAR_COLLAPSIBLE_VALUES),
  };
}

export const PreferencesStoreProvider = ({
  children,
  themeMode,
  themePreset,
  font,
  contentLayout,
  navbarStyle,
}: {
  children: React.ReactNode;
  themeMode: PreferencesState["themeMode"];
  themePreset: PreferencesState["themePreset"];
  font: PreferencesState["font"];
  contentLayout: PreferencesState["contentLayout"];
  navbarStyle: PreferencesState["navbarStyle"];
}) => {
  const [store] = useState<StoreApi<PreferencesState>>(() =>
    createPreferencesStore({
      themeMode,
      themePreset,
      font,
      contentLayout,
      navbarStyle,
    }),
  );

  const domSnapshotRef = useRef<Partial<PreferencesState> | null>(null);

  useEffect(() => {
    const domState = readDomState();
    domSnapshotRef.current = domState;

    store.setState((prev) => ({
      ...prev,
      ...domState,
      ...readShortcutPreferences(),
      isSynced: true,
    }));

    function syncShortcuts(expectedStorageArea?: Storage) {
      const preferences = readShortcutPreferences(expectedStorageArea);
      if (!preferences) return;
      const current = store.getState();
      if (
        current.workspaceShortcutsEnabled !== preferences.workspaceShortcutsEnabled ||
        current.singleKeyShortcutsEnabled !== preferences.singleKeyShortcutsEnabled
      ) {
        store.setState(preferences);
      }
    }

    function handleStorage(event: StorageEvent) {
      const { key, storageArea } = event;
      if (key !== null && key !== WORKSPACE_SHORTCUTS_STORAGE_KEY && key !== SINGLE_KEY_SHORTCUTS_STORAGE_KEY) return;
      if (storageArea) syncShortcuts(storageArea);
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) syncShortcuts();
    }

    window.addEventListener("storage", handleStorage);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [store]);

  useEffect(() => {
    let unsubscribeMedia: (() => void) | undefined;

    const applyFromMode = (mode: PreferencesState["themeMode"]) => {
      unsubscribeMedia?.();
      const resolved = applyThemeMode(mode);
      store.setState((prev) => ({ ...prev, resolvedThemeMode: resolved }));

      if (mode === "system") {
        unsubscribeMedia = subscribeToSystemTheme(() => {
          const next = applyThemeMode("system");
          store.setState((prev) => ({ ...prev, resolvedThemeMode: next }));
        });
      }
    };

    const startMode = domSnapshotRef.current?.themeMode ?? store.getState().themeMode;
    applyFromMode(startMode);

    const unsubscribeStore = store.subscribe((s, p) => {
      if (s.themeMode !== p.themeMode) applyFromMode(s.themeMode);
    });

    return () => {
      unsubscribeMedia?.();
      unsubscribeStore();
    };
  }, [store]);

  return <PreferencesStoreContext.Provider value={store}>{children}</PreferencesStoreContext.Provider>;
};

export const usePreferencesStore = <T,>(selector: (state: PreferencesState) => T): T => {
  const store = useContext(PreferencesStoreContext);
  if (!store) throw new Error("Missing PreferencesStoreProvider");
  return useStore(store, selector);
};
