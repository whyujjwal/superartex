import { createStore } from "zustand/vanilla";

import type { FontKey } from "@/lib/fonts/registry";
import type {
  ContentLayout,
  FocusOutline,
  MotionPreference,
  NavbarStyle,
  SidebarCollapsible,
  SidebarVariant,
  UiScale,
} from "@/lib/preferences/layout";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import type { ResolvedThemeMode, ThemeMode, ThemePreset } from "@/lib/preferences/theme";

const shortcutDefaults = { workspaceShortcutsEnabled: true, singleKeyShortcutsEnabled: true };

export type PreferencesState = {
  themeMode: ThemeMode;
  resolvedThemeMode: ResolvedThemeMode;
  themePreset: ThemePreset;
  font: FontKey;
  uiScale: UiScale;
  motion: MotionPreference;
  focusOutline: FocusOutline;
  contentLayout: ContentLayout;
  navbarStyle: NavbarStyle;
  sidebarVariant: SidebarVariant;
  sidebarCollapsible: SidebarCollapsible;
  workspaceShortcutsEnabled: boolean;
  singleKeyShortcutsEnabled: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  setResolvedThemeMode: (mode: ResolvedThemeMode) => void;
  setThemePreset: (preset: ThemePreset) => void;
  setFont: (font: FontKey) => void;
  setUiScale: (scale: UiScale) => void;
  setMotion: (motion: MotionPreference) => void;
  setFocusOutline: (outline: FocusOutline) => void;
  setContentLayout: (layout: ContentLayout) => void;
  setNavbarStyle: (style: NavbarStyle) => void;
  setSidebarVariant: (variant: SidebarVariant) => void;
  setSidebarCollapsible: (mode: SidebarCollapsible) => void;
  setWorkspaceShortcutsEnabled: (enabled: boolean) => void;
  setSingleKeyShortcutsEnabled: (enabled: boolean) => void;
  restoreShortcutDefaults: () => void;
  isSynced: boolean;
  setIsSynced: (val: boolean) => void;
};

export const createPreferencesStore = (init?: Partial<PreferencesState>) =>
  createStore<PreferencesState>()((set) => ({
    themeMode: init?.themeMode ?? PREFERENCE_DEFAULTS.theme_mode,
    resolvedThemeMode: init?.resolvedThemeMode ?? "light",
    themePreset: init?.themePreset ?? PREFERENCE_DEFAULTS.theme_preset,
    font: init?.font ?? PREFERENCE_DEFAULTS.font,
    uiScale: init?.uiScale ?? PREFERENCE_DEFAULTS.ui_scale,
    motion: init?.motion ?? PREFERENCE_DEFAULTS.motion,
    focusOutline: init?.focusOutline ?? PREFERENCE_DEFAULTS.focus_outline,
    contentLayout: init?.contentLayout ?? PREFERENCE_DEFAULTS.content_layout,
    navbarStyle: init?.navbarStyle ?? PREFERENCE_DEFAULTS.navbar_style,
    sidebarVariant: init?.sidebarVariant ?? PREFERENCE_DEFAULTS.sidebar_variant,
    sidebarCollapsible: init?.sidebarCollapsible ?? PREFERENCE_DEFAULTS.sidebar_collapsible,
    workspaceShortcutsEnabled: init?.workspaceShortcutsEnabled ?? shortcutDefaults.workspaceShortcutsEnabled,
    singleKeyShortcutsEnabled: init?.singleKeyShortcutsEnabled ?? shortcutDefaults.singleKeyShortcutsEnabled,
    setThemeMode: (mode) => set({ themeMode: mode }),
    setResolvedThemeMode: (mode) => set({ resolvedThemeMode: mode }),
    setThemePreset: (preset) => set({ themePreset: preset }),
    setFont: (font) => set({ font }),
    setUiScale: (scale) => set({ uiScale: scale }),
    setMotion: (motion) => set({ motion }),
    setFocusOutline: (focusOutline) => set({ focusOutline }),
    setContentLayout: (layout) => set({ contentLayout: layout }),
    setNavbarStyle: (style) => set({ navbarStyle: style }),
    setSidebarVariant: (variant) => set({ sidebarVariant: variant }),
    setSidebarCollapsible: (mode) => set({ sidebarCollapsible: mode }),
    setWorkspaceShortcutsEnabled: (enabled) => set({ workspaceShortcutsEnabled: enabled }),
    setSingleKeyShortcutsEnabled: (enabled) => set({ singleKeyShortcutsEnabled: enabled }),
    restoreShortcutDefaults: () => set(shortcutDefaults),
    isSynced: init?.isSynced ?? false,
    setIsSynced: (val) => set({ isSynced: val }),
  }));
