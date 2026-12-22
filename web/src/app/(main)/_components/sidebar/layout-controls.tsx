"use client";

import {
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Settings, X } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type FontKey, fontOptions } from "@/lib/fonts/registry";
import {
  type ImportedAppearanceSettings,
  MAX_APPEARANCE_FILE_BYTES,
  parseAppearanceFile,
  serializeAppearanceChangesFile,
  serializeAppearanceFile,
  serializeChangedAppearanceFile,
} from "@/lib/preferences/appearance-file";
import {
  type ContentLayout,
  FOCUS_OUTLINE_OPTIONS,
  type FocusOutline,
  MOTION_OPTIONS,
  type MotionPreference,
  type NavbarStyle,
  type SidebarCollapsible,
  type SidebarVariant,
  UI_SCALE_OPTIONS,
  type UiScale,
} from "@/lib/preferences/layout";
import {
  applyContentLayout,
  applyFocusOutline,
  applyFont,
  applyMotion,
  applyNavbarStyle,
  applySidebarCollapsible,
  applySidebarVariant,
  applyUiScale,
} from "@/lib/preferences/layout-utils";
import { PREFERENCE_DEFAULTS, type PreferenceKey, type PreferenceValueMap } from "@/lib/preferences/preferences-config";
import { persistPreference } from "@/lib/preferences/preferences-storage";
import { THEME_PRESET_OPTIONS, type ThemeMode, type ThemePreset } from "@/lib/preferences/theme";
import { applyThemePreset } from "@/lib/preferences/theme-utils";
import { copyText } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { AppearanceChangesPreview, useAppearanceReview } from "./appearance-changes-preview";
import {
  appearanceLabels,
  appearanceValueLabel,
  formatChangedAppearanceSettings,
  matchesAppearanceFilter,
  normalizeAppearanceFilter,
} from "./appearance-labels";
import { downloadAppearanceJson, getNamedAppearanceFilename } from "./download-appearance-json";
import { PasteAppearanceJson } from "./paste-appearance-json";

const appearanceKeys = Object.keys(PREFERENCE_DEFAULTS) as PreferenceKey[];
const settingControlSelector = '[role="combobox"], [role="radio"][aria-checked="true"]';
const SAVED_APPEARANCE_KEY = "superartex-saved-appearance";
const SAVED_APPEARANCE_METADATA_KEY = "superartex-saved-appearance-meta";
const MAX_SAVED_APPEARANCE_NAME_LENGTH = 60;

const appearanceGroupLabels = {
  all: "All settings",
  accessibility: "Accessibility",
  theme: "Theme and fonts",
  layout: "Layout",
} as const;
type AppearanceGroup = keyof typeof appearanceGroupLabels;

const groupBySetting = {
  theme_preset: "theme",
  font: "theme",
  ui_scale: "accessibility",
  motion: "accessibility",
  focus_outline: "accessibility",
  theme_mode: "theme",
  content_layout: "layout",
  navbar_style: "layout",
  sidebar_variant: "layout",
  sidebar_collapsible: "layout",
} satisfies Record<PreferenceKey, Exclude<AppearanceGroup, "all">>;

type AppearanceSelectionOrigin = "file" | "paste" | "saved" | "defaults";
const appearanceSelectionMessages = {
  file: "Appearance imported.",
  paste: "Appearance imported.",
  saved: "Saved appearance applied.",
  defaults: "Selected settings reset to defaults.",
} satisfies Record<AppearanceSelectionOrigin, string>;
type ImportReview = { settings: ImportedAppearanceSettings } & ({ origin: "file"; name: string } | { origin: "saved" });
type SavedAppearanceMetadata = { savedAt: Date | null; name: string };
type SavedAppearance = SavedAppearanceMetadata & { status: "saved"; text: string; settings: PreferenceValueMap };
type StoredAppearance = SavedAppearance | { status: "empty" | "invalid" | "unavailable" };
type SavedAppearanceNameEdit = { original: SavedAppearance; draft: string };
type SavedAppearanceUndo = { previous: SavedAppearance; replacement: SavedAppearance | null };
type UndoSnapshot = { appearance: PreferenceValueMap; sequence: number } & (
  | { kind: "reset" }
  | { kind: "apply"; applied: ImportedAppearanceSettings; keys: PreferenceKey[]; origin: AppearanceSelectionOrigin }
);
type SettingValue = { key: PreferenceKey; value: PreferenceValueMap[PreferenceKey] };
type SettingChangeSnapshot = SettingValue & {
  applied: SettingValue["value"];
  source: "default" | "saved";
};

function getUndoableAppliedKeys(snapshot: UndoSnapshot | null, appearance: PreferenceValueMap) {
  return snapshot?.kind === "apply" ? snapshot.keys.filter((key) => appearance[key] === snapshot.applied[key]) : [];
}

function parseSavedAppearance(text: string): PreferenceValueMap | null {
  if (
    text.length > MAX_APPEARANCE_FILE_BYTES ||
    new TextEncoder().encode(text).byteLength > MAX_APPEARANCE_FILE_BYTES
  ) {
    return null;
  }
  const settings = parseAppearanceFile(text);
  if (!settings || appearanceKeys.some((key) => settings[key] === undefined)) return null;
  return settings as PreferenceValueMap;
}

const emptySavedAppearanceMetadata: SavedAppearanceMetadata = { savedAt: null, name: "" };

function readSavedAppearanceMetadata(snapshot: string): SavedAppearanceMetadata {
  try {
    const text = window.localStorage.getItem(SAVED_APPEARANCE_METADATA_KEY);
    if (text === null) return emptySavedAppearanceMetadata;
    const metadata = JSON.parse(text);
    if (metadata?.snapshot !== snapshot) return emptySavedAppearanceMetadata;

    const date = typeof metadata.savedAt === "string" ? new Date(metadata.savedAt) : null;
    const savedAt = date && Number.isFinite(date.getTime()) && date.toISOString() === metadata.savedAt ? date : null;
    const name =
      typeof metadata.name === "string" && metadata.name.length <= MAX_SAVED_APPEARANCE_NAME_LENGTH
        ? metadata.name.trim()
        : "";
    return { savedAt, name };
  } catch {
    return emptySavedAppearanceMetadata;
  }
}

function removeSavedAppearanceMetadata() {
  try {
    window.localStorage.removeItem(SAVED_APPEARANCE_METADATA_KEY);
  } catch {
    // Metadata cleanup is best effort.
  }
}

function writeSavedAppearanceMetadata(snapshot: string, { savedAt, name }: SavedAppearanceMetadata) {
  window.localStorage.setItem(
    SAVED_APPEARANCE_METADATA_KEY,
    JSON.stringify({ snapshot, savedAt: savedAt?.toISOString() ?? null, ...(name ? { name } : {}) }),
  );
}

function readSavedAppearance(): StoredAppearance {
  try {
    const text = window.localStorage.getItem(SAVED_APPEARANCE_KEY);
    if (text === null) return { status: "empty" };
    const settings = parseSavedAppearance(text);
    return settings ? { status: "saved", text, settings, ...readSavedAppearanceMetadata(text) } : { status: "invalid" };
  } catch {
    return { status: "unavailable" };
  }
}

function sameAppearance(left: PreferenceValueMap, right: ImportedAppearanceSettings) {
  return appearanceKeys.every((key) => left[key] === right[key]);
}

function sameSavedAppearanceRevision(left: SavedAppearance, right: SavedAppearance) {
  return left.text === right.text && left.name === right.name && left.savedAt?.getTime() === right.savedAt?.getTime();
}

function canUndoSavedAppearance(undo: SavedAppearanceUndo, stored: StoredAppearance) {
  return undo.replacement
    ? stored.status === "saved" && sameSavedAppearanceRevision(stored, undo.replacement)
    : stored.status === "empty";
}

function getSavedReviewNotice(review: ImportReview | null, stored: StoredAppearance) {
  if (review?.origin !== "saved") return "";
  if (stored.status !== "saved")
    return "Saved appearance is no longer available. This review still shows the earlier snapshot.";
  if (!sameAppearance(stored.settings, review.settings)) {
    return "Saved appearance has changed. This review still shows the earlier snapshot.";
  }
  return "";
}

// Keep these media queries aligned with the Appearance rules in globals.css.
const systemPreferenceDescriptions = {
  motion: {
    query: "(prefers-reduced-motion: reduce)",
    active: "System motion reduction is on.",
    inactive: "System motion reduction is off.",
  },
  focus_outline: {
    query: "(prefers-contrast: more), (forced-colors: active)",
    active: "Using a strong outline for system contrast.",
    inactive: "Using the standard outline.",
  },
} as const;

type SystemPreferenceKey = keyof typeof systemPreferenceDescriptions;

function SystemPreferenceDescription({ id, setting }: { id: string; setting: SystemPreferenceKey }) {
  const { query, active, inactive } = systemPreferenceDescriptions[setting];
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  const matches = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );

  return (
    <p id={id} aria-live="polite" className="text-muted-foreground text-xs">
      {matches ? active : inactive}
    </p>
  );
}

export function LayoutControls() {
  const appearance = usePreferencesStore(
    useShallow((state) => ({
      theme_mode: state.themeMode,
      theme_preset: state.themePreset,
      font: state.font,
      ui_scale: state.uiScale,
      motion: state.motion,
      focus_outline: state.focusOutline,
      content_layout: state.contentLayout,
      navbar_style: state.navbarStyle,
      sidebar_variant: state.sidebarVariant,
      sidebar_collapsible: state.sidebarCollapsible,
    })),
  );
  const {
    theme_mode: themeMode,
    theme_preset: themePreset,
    font,
    ui_scale: uiScale,
    motion,
    focus_outline: focusOutline,
    content_layout: contentLayout,
    navbar_style: navbarStyle,
    sidebar_variant: variant,
    sidebar_collapsible: collapsible,
  } = appearance;
  const resolvedThemeMode = usePreferencesStore((s) => s.resolvedThemeMode);
  const selectedPreset = THEME_PRESET_OPTIONS.find((preset) => preset.value === themePreset);
  const setThemeMode = usePreferencesStore((s) => s.setThemeMode);
  const setThemePreset = usePreferencesStore((s) => s.setThemePreset);
  const setContentLayout = usePreferencesStore((s) => s.setContentLayout);
  const setNavbarStyle = usePreferencesStore((s) => s.setNavbarStyle);
  const setSidebarVariant = usePreferencesStore((s) => s.setSidebarVariant);
  const setSidebarCollapsible = usePreferencesStore((s) => s.setSidebarCollapsible);
  const setFont = usePreferencesStore((s) => s.setFont);
  const setUiScale = usePreferencesStore((s) => s.setUiScale);
  const setMotion = usePreferencesStore((s) => s.setMotion);
  const setFocusOutline = usePreferencesStore((s) => s.setFocusOutline);
  const appearanceId = useId();
  const systemMotionDescriptionId = motion === "system" ? `${appearanceId}-motion-system` : undefined;
  const systemFocusDescriptionId = focusOutline === "system" ? `${appearanceId}-focus-outline-system` : undefined;
  const appearanceOpen = useRef(false);
  const importInput = useRef<HTMLInputElement>(null);
  const backupsHeading = useRef<HTMLHeadingElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const saveAppearanceButton = useRef<HTMLButtonElement>(null);
  const reviewSavedButton = useRef<HTMLButtonElement>(null);
  const exportSavedButton = useRef<HTMLButtonElement>(null);
  const editSavedAppearanceNameButton = useRef<HTMLButtonElement>(null);
  const savedAppearanceNameInput = useRef<HTMLInputElement>(null);
  const cancelFileImportButton = useRef<HTMLButtonElement>(null);
  const importReviewSection = useRef<HTMLElement>(null);
  const importReviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewLatestSavedButton = useRef<HTMLButtonElement>(null);
  const fileReadSequence = useRef(0);
  const undoSequence = useRef(0);
  const restoreDefaultsButton = useRef<HTMLButtonElement>(null);
  const reviewDefaultsButton = useRef<HTMLButtonElement>(null);
  const defaultsReviewHeading = useRef<HTMLHeadingElement>(null);
  const settingsFilterInput = useRef<HTMLInputElement>(null);
  const exportVisibleSettingsButton = useRef<HTMLButtonElement>(null);
  const settingsRows = useRef<HTMLDivElement>(null);
  const filterJumpTarget = useRef<{ control: HTMLElement; key: "ArrowDown" | "ArrowUp" }>(null);
  const currentOptionsOnlyFilter = useRef<HTMLButtonElement>(null);
  const changedOnlyFilter = useRef<HTMLButtonElement>(null);
  const savedDifferencesFilter = useRef<HTMLButtonElement>(null);
  const focusAfterSelect = useRef<{ key: PreferenceKey; target: HTMLButtonElement }>(null);
  const focusAfterSettingChange = useRef<SettingValue & { row: Element }>(null);
  const [settingsFilter, setSettingsFilter] = useState("");
  const [settingsGroup, setSettingsGroup] = useState<AppearanceGroup>("all");
  const [matchCurrentOptions, setMatchCurrentOptions] = useState(false);
  const [showChangedOnly, setShowChangedOnly] = useState(false);
  const [showSavedDifferencesOnly, setShowSavedDifferencesOnly] = useState(false);
  const [isImportDragOver, setIsImportDragOver] = useState(false);
  const [isReadingImport, setIsReadingImport] = useState(false);
  const [importReview, setImportReview] = useState<ImportReview | null>(null);
  const [isReviewingDefaults, setIsReviewingDefaults] = useState(false);
  const [storedAppearance, setStoredAppearance] = useState<StoredAppearance>({ status: "empty" });
  const [savedAppearanceUndo, setSavedAppearanceUndo] = useState<SavedAppearanceUndo | null>(null);
  const [savedAppearanceNameEdit, setSavedAppearanceNameEdit] = useState<SavedAppearanceNameEdit | null>(null);
  const isEditingSavedAppearanceName = savedAppearanceNameEdit !== null;
  const { status: savedAppearanceStatus } = storedAppearance;
  const namedAppearanceFilename =
    storedAppearance.status === "saved" ? getNamedAppearanceFilename(storedAppearance.name) : undefined;
  const savedReviewNotice = getSavedReviewNotice(importReview, storedAppearance);
  const appearanceReview = useAppearanceReview(appearance, importReview?.settings ?? null);
  const defaultsReview = useAppearanceReview(appearance, isReviewingDefaults ? PREFERENCE_DEFAULTS : null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);
  const [settingChangeSnapshot, setSettingChangeSnapshot] = useState<SettingChangeSnapshot | null>(null);
  const isChanged = (key: PreferenceKey) => appearance[key] !== PREFERENCE_DEFAULTS[key];
  const isDefaultAppearance = !appearanceKeys.some(isChanged);
  const changedSettingsText = formatChangedAppearanceSettings(appearance);
  const changedSettingsJson = serializeChangedAppearanceFile(appearance);
  const canUndoReset = undoSnapshot?.kind === "reset" && isDefaultAppearance;
  const undoableAppliedKeys = getUndoableAppliedKeys(undoSnapshot, appearance);
  const canUndoSelectedReset =
    undoSnapshot?.kind === "apply" && undoSnapshot.origin === "defaults" && undoableAppliedKeys.length > 0;
  const undoableSettingChange =
    settingChangeSnapshot && appearance[settingChangeSnapshot.key] === settingChangeSnapshot.applied
      ? settingChangeSnapshot
      : null;
  const filter = normalizeAppearanceFilter(settingsFilter);
  const hasGroupFilter = settingsGroup !== "all";
  const hasNonComparisonFilter = Boolean(filter) || showChangedOnly || hasGroupFilter;
  const comparedAppearance =
    showSavedDifferencesOnly && storedAppearance.status === "saved" ? storedAppearance.settings : null;
  const activeFilterCount =
    Number(Boolean(filter)) +
    Number(Boolean(filter) && matchCurrentOptions) +
    Number(showChangedOnly) +
    Number(hasGroupFilter) +
    Number(Boolean(comparedAppearance));
  const filtersActive = activeFilterCount > 0;
  const matchesSettingSearch = (key: PreferenceKey, value: string = appearance[key]) =>
    matchesAppearanceFilter(key, filter, matchCurrentOptions ? value : undefined);
  const matchesFilter = (key: PreferenceKey) =>
    (!hasGroupFilter || groupBySetting[key] === settingsGroup) &&
    matchesSettingSearch(key) &&
    (!showChangedOnly || isChanged(key)) &&
    (!comparedAppearance || appearance[key] !== comparedAppearance[key]);
  const matchingSettingKeys = appearanceKeys.filter(matchesFilter);
  const matchingSettingsCount = matchingSettingKeys.length;
  const filterJumpHintId = matchingSettingsCount > 0 ? `${appearanceId}-filter-jump-hint` : undefined;
  const filterJumpHint = "Press Down Arrow to focus the first visible setting or Up Arrow to focus the last.";
  let emptyMessage = "No appearance settings match.";
  if (comparedAppearance) {
    emptyMessage = hasNonComparisonFilter
      ? "No appearance settings match these filters."
      : "Current settings match the saved appearance.";
  } else if (showChangedOnly) {
    emptyMessage =
      filter || hasGroupFilter
        ? "No changed appearance settings match."
        : "All appearance settings are at their defaults.";
  }

  const refreshSavedAppearance = useCallback(
    (replacementObserved = false) => {
      const stored = readSavedAppearance();
      const saveButton = saveAppearanceButton.current;
      const focused = saveButton?.ownerDocument.activeElement;
      const comparisonControl = savedDifferencesFilter.current;
      const undoInvalidated =
        savedAppearanceUndo &&
        (replacementObserved || (stored.status !== "unavailable" && !canUndoSavedAppearance(savedAppearanceUndo, stored)));
      if (saveButton?.parentElement?.contains(focused ?? null)) {
        const action = focused?.getAttribute("data-saved-appearance-action");
        const undoDisappears = action === "undo" && undoInvalidated;
        const savedActionDisappears =
          stored.status !== "saved" && (action === "saved" || (action === "stored" && stored.status !== "invalid"));
        const namedExportDisappears =
          action === "named-export" && (stored.status !== "saved" || !getNamedAppearanceFilename(stored.name));
        if (undoDisappears || savedActionDisappears) {
          saveButton.focus({ preventScroll: true });
        } else if (namedExportDisappears) {
          const focusTarget = stored.status === "saved" ? exportSavedButton.current : saveButton;
          focusTarget?.focus({ preventScroll: true });
        }
      }
      if (
        focused &&
        focused === reviewLatestSavedButton.current &&
        (stored.status !== "saved" || !getSavedReviewNotice(importReview, stored))
      ) {
        importReviewHeading.current?.focus();
      }
      if (comparedAppearance && comparisonControl && stored.status === "saved") {
        const setting = focused?.closest("[data-appearance-setting]");
        const focusedKey = setting?.getAttribute("data-appearance-setting");
        const disappearingKey = appearanceKeys.find(
          (key) =>
            key === focusedKey &&
            appearance[key] !== comparedAppearance[key] &&
            appearance[key] === stored.settings[key],
        );
        if (disappearingKey) {
          if (setting?.getAttribute("role") === "listbox") {
            focusAfterSelect.current = { key: disappearingKey, target: comparisonControl };
          } else {
            comparisonControl.focus({ preventScroll: true });
          }
        }
      }
      setStoredAppearance(stored);
      if (undoInvalidated) setSavedAppearanceUndo(null);
      if (stored.status !== "saved") {
        if (
          (comparisonControl && focused === comparisonControl) ||
          (comparedAppearance && !hasNonComparisonFilter && focused === exportVisibleSettingsButton.current) ||
          focused?.hasAttribute("data-appearance-saved-value-action")
        ) {
          settingsFilterInput.current?.focus({ preventScroll: true });
        }
        setShowSavedDifferencesOnly(false);
        setSavedAppearanceNameEdit(null);
      }
      return stored;
    },
    [appearance, comparedAppearance, hasNonComparisonFilter, importReview, savedAppearanceUndo],
  );

  useEffect(() => {
    if (isEditingSavedAppearanceName) savedAppearanceNameInput.current?.focus();
  }, [isEditingSavedAppearanceName]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (!appearanceOpen.current) return;
      const { key } = event;
      if (key !== SAVED_APPEARANCE_KEY && key !== SAVED_APPEARANCE_METADATA_KEY && key !== null) return;
      try {
        if (event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      // A replacement can already be gone by the time its storage event is delivered.
      refreshSavedAppearance(key === SAVED_APPEARANCE_KEY && event.newValue !== null);
    }

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [refreshSavedAppearance]);

  useEffect(() => {
    setUndoSnapshot((snapshot) => {
      if (!snapshot) return null;
      if (snapshot.kind === "reset") return isDefaultAppearance ? snapshot : null;

      // Once edited, a preference stays out of undo even if it later matches the applied value.
      const keys = getUndoableAppliedKeys(snapshot, appearance);
      if (keys.length === snapshot.keys.length) return snapshot;
      return keys.length ? { ...snapshot, keys } : null;
    });
    setSettingChangeSnapshot((snapshot) => {
      if (snapshot && appearance[snapshot.key] !== snapshot.applied) return null;
      return snapshot;
    });
  }, [appearance, isDefaultAppearance]);

  useEffect(() => {
    if (importReview) importReviewHeading.current?.focus();
  }, [importReview]);

  useEffect(() => {
    if (isReviewingDefaults) defaultsReviewHeading.current?.focus();
  }, [isReviewingDefaults]);

  useLayoutEffect(() => {
    const pending = focusAfterSettingChange.current;
    if (!pending || appearance[pending.key] !== pending.value) return;
    focusAfterSettingChange.current = null;
    const control = pending.row.querySelector<HTMLElement>(settingControlSelector);
    (control ?? settingsFilterInput.current)?.focus();
  }, [appearance]);

  const clearSettingsFilter = () => {
    setSettingsFilter("");
    settingsFilterInput.current?.focus();
  };

  const handleSettingsFindShortcut = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const input = settingsFilterInput.current;
    if (
      !appearanceOpen.current ||
      !input ||
      event.defaultPrevented ||
      event.ctrlKey === event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229 ||
      event.key.toLowerCase() !== "f" ||
      !event.currentTarget.contains(event.target as Node)
    ) {
      return;
    }

    event.preventDefault();
    if (event.repeat) return;
    input.focus();
    input.select();
  };

  const handleSettingsFilterKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const { key } = event;
    if (
      (key !== "ArrowDown" && key !== "ArrowUp") ||
      event.defaultPrevented ||
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    ) {
      return;
    }

    const rows = settingsRows.current?.querySelectorAll(":scope > [data-appearance-setting]:not([hidden])");
    const row = rows?.item(key === "ArrowDown" ? 0 : rows.length - 1);
    const control = row?.querySelector<HTMLElement>(settingControlSelector);
    if (!control) return;
    event.preventDefault();
    event.stopPropagation();
    filterJumpTarget.current = { control, key };
    control.focus();
  };

  const preventFilterJumpRepeat = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = filterJumpTarget.current;
    if (!target || event.key !== target.key || event.target !== target.control) return;
    if (!event.repeat) {
      filterJumpTarget.current = null;
      return;
    }

    // A held jump key can otherwise open the select or move within the radio group.
    event.preventDefault();
    event.stopPropagation();
  };

  const getFilterFocusTarget = (key: PreferenceKey, value: string) => {
    if (showChangedOnly && value === PREFERENCE_DEFAULTS[key]) return changedOnlyFilter.current;
    if (comparedAppearance && value === comparedAppearance[key]) return savedDifferencesFilter.current;
    if (matchCurrentOptions && !matchesSettingSearch(key, value)) return currentOptionsOnlyFilter.current;
    return null;
  };

  const saveAppearancePreference = (key: PreferenceKey, value: string) => {
    setSettingChangeSnapshot((snapshot) => (snapshot?.key === key && value !== snapshot.applied ? null : snapshot));
    const focusTarget = getFilterFocusTarget(key, value);
    if (focusTarget) {
      const focusedSetting = document.activeElement?.closest(`[data-appearance-setting="${key}"]`);
      if (focusedSetting?.getAttribute("role") === "listbox") {
        focusAfterSelect.current = { key, target: focusTarget };
      } else if (focusedSetting) {
        focusTarget.focus();
      }
    }
    void persistPreference(key, value);
  };

  const restoreFocusAfterSelect = (key: PreferenceKey, event: Event) => {
    const pending = focusAfterSelect.current;
    if (pending?.key !== key) return;
    focusAfterSelect.current = null;
    const needsFocus = document.activeElement === document.body;
    // A second snapshot change can make this Select's trigger visible again before it closes.
    if (
      needsFocus &&
      settingsRows.current?.querySelector(`:scope > [data-appearance-setting="${key}"]:not([hidden])`)
    ) {
      return;
    }
    event.preventDefault();
    if (needsFocus) {
      (pending.target.isConnected ? pending.target : settingsFilterInput.current)?.focus();
    }
  };

  const onThemePresetChange = (preset: ThemePreset) => {
    applyThemePreset(preset);
    setThemePreset(preset);
    saveAppearancePreference("theme_preset", preset);
  };

  const onThemeModeChange = (mode: ThemeMode | "") => {
    if (!mode) return;
    setThemeMode(mode);
    saveAppearancePreference("theme_mode", mode);
  };

  const onContentLayoutChange = (layout: ContentLayout | "") => {
    if (!layout) return;
    applyContentLayout(layout);
    setContentLayout(layout);
    saveAppearancePreference("content_layout", layout);
  };

  const onNavbarStyleChange = (style: NavbarStyle | "") => {
    if (!style) return;
    applyNavbarStyle(style);
    setNavbarStyle(style);
    saveAppearancePreference("navbar_style", style);
  };

  const onSidebarStyleChange = (value: SidebarVariant | "") => {
    if (!value) return;
    setSidebarVariant(value);
    applySidebarVariant(value);
    saveAppearancePreference("sidebar_variant", value);
  };

  const onSidebarCollapseModeChange = (value: SidebarCollapsible | "") => {
    if (!value) return;
    setSidebarCollapsible(value);
    applySidebarCollapsible(value);
    saveAppearancePreference("sidebar_collapsible", value);
  };

  const onFontChange = (value: FontKey | "") => {
    if (!value) return;
    applyFont(value);
    setFont(value);
    saveAppearancePreference("font", value);
  };

  const onUiScaleChange = (scale: UiScale | "") => {
    if (!scale) return;
    applyUiScale(scale);
    setUiScale(scale);
    saveAppearancePreference("ui_scale", scale);
  };

  const onMotionChange = (value: MotionPreference | "") => {
    if (!value) return;
    applyMotion(value);
    setMotion(value);
    saveAppearancePreference("motion", value);
  };

  const onFocusOutlineChange = (value: FocusOutline | "") => {
    if (!value) return;
    applyFocusOutline(value);
    setFocusOutline(value);
    saveAppearancePreference("focus_outline", value);
  };

  const applyPreferences = (settings: Partial<PreferenceValueMap>, keys = appearanceKeys) => {
    const apply = <K extends PreferenceKey>(key: K, onChange: (value: PreferenceValueMap[K]) => void) => {
      const value = settings[key];
      if (value !== undefined && value !== appearance[key] && keys.includes(key)) onChange(value);
    };
    apply("theme_preset", onThemePresetChange);
    apply("theme_mode", onThemeModeChange);
    apply("content_layout", onContentLayoutChange);
    apply("navbar_style", onNavbarStyleChange);
    apply("sidebar_variant", onSidebarStyleChange);
    apply("sidebar_collapsible", onSidebarCollapseModeChange);
    apply("font", onFontChange);
    apply("ui_scale", onUiScaleChange);
    apply("motion", onMotionChange);
    apply("focus_outline", onFocusOutlineChange);
  };

  const applySettingValue = (
    key: PreferenceKey,
    source: SettingChangeSnapshot["source"],
    trigger: HTMLButtonElement,
  ) => {
    let settings = PREFERENCE_DEFAULTS;
    if (source === "saved") {
      const latest = getUnchangedSavedAppearance("Could not read saved appearance in this browser.");
      if (latest?.status !== "saved") return;
      settings = latest.settings;
    }
    if (settings[key] === appearance[key]) return;
    const value = settings[key];
    const focusTarget = getFilterFocusTarget(key, value);
    if (focusTarget) {
      focusTarget.focus();
    } else {
      const row = trigger.closest("[data-appearance-setting]");
      if (row) focusAfterSettingChange.current = { key, row, value };
    }
    applyPreferences(settings, [key]);
    setSettingChangeSnapshot({ key, value: appearance[key], applied: value, source });
  };

  const undoSettingChange = () => {
    if (!undoableSettingChange) return;
    invalidateFileRead();
    const { key, value } = undoableSettingChange;
    const row = settingsRows.current?.querySelector(`[data-appearance-setting="${key}"]`);
    if (row && !getFilterFocusTarget(key, value) && matchesSettingSearch(key, value)) {
      focusAfterSettingChange.current = { key, row, value };
    } else {
      settingsFilterInput.current?.focus();
    }
    setSettingChangeSnapshot(null);
    applyPreferences({ [key]: value }, [key]);
    toast.success(`${appearanceLabels[key]} restored.`);
  };

  const getSavedValueDescriptionId = (key: PreferenceKey) =>
    comparedAppearance && appearance[key] !== comparedAppearance[key]
      ? `${appearanceId}-${key}-saved-value`
      : undefined;

  const getSettingDescriptionIds = (key: SystemPreferenceKey, systemDescriptionId?: string) =>
    [getSavedValueDescriptionId(key), systemDescriptionId].filter(Boolean).join(" ") || undefined;

  const renderSettingHeading = (key: PreferenceKey, labelId: string, controlId?: string) => {
    const savedValueDescriptionId = getSavedValueDescriptionId(key);
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Label id={labelId} htmlFor={controlId} className="font-medium text-xs">
          {appearanceLabels[key]}
        </Label>
        {isChanged(key) && (
          <div className="flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              aria-label={`Restore default for ${appearanceLabels[key]}`}
              aria-describedby={`${labelId}-default`}
              onClick={(event) => applySettingValue(key, "default", event.currentTarget)}
            >
              Restore default
            </Button>
            <span id={`${labelId}-default`} className="wrap-anywhere min-w-0 text-muted-foreground text-xs">
              Default is {appearanceValueLabel(key, PREFERENCE_DEFAULTS[key])}
            </span>
          </div>
        )}
        {comparedAppearance && savedValueDescriptionId && (
          <div className="flex max-w-full basis-full flex-wrap items-center gap-x-1 gap-y-0.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              aria-label={`Use saved value for ${appearanceLabels[key]}`}
              aria-describedby={savedValueDescriptionId}
              data-appearance-saved-value-action=""
              onClick={(event) => applySettingValue(key, "saved", event.currentTarget)}
            >
              Use saved value
            </Button>
            <span id={savedValueDescriptionId} className="wrap-anywhere min-w-0 text-muted-foreground text-xs">
              Saved value is {appearanceValueLabel(key, comparedAppearance[key])}
            </span>
          </div>
        )}
      </div>
    );
  };

  const invalidateFileRead = () => {
    fileReadSequence.current++;
    setIsReadingImport(false);
  };

  const applyAppearanceSelection = (
    settings: ImportedAppearanceSettings,
    selectedKeys: PreferenceKey[],
    origin: AppearanceSelectionOrigin = "paste",
  ) => {
    invalidateFileRead();
    const keys = selectedKeys.filter((key) => settings[key] !== undefined && settings[key] !== appearance[key]);
    if (!keys.length) {
      toast.success("No appearance changes.");
      return;
    }

    const sequence = ++undoSequence.current;
    setSettingChangeSnapshot(null);
    applyPreferences(settings, keys);
    setUndoSnapshot({ kind: "apply", appearance, sequence, applied: settings, keys, origin });
    toast.success(appearanceSelectionMessages[origin]);
  };

  const getUnchangedSavedAppearance = (unavailableMessage: string) => {
    const latest = refreshSavedAppearance();
    if (latest.status === "unavailable") {
      toast.error(unavailableMessage);
      return null;
    }
    if (
      latest.status !== storedAppearance.status ||
      (latest.status === "saved" &&
        storedAppearance.status === "saved" &&
        !sameAppearance(latest.settings, storedAppearance.settings))
    ) {
      toast.error("Saved appearance changed. Try again.");
      return null;
    }
    return latest;
  };

  const closeSavedAppearanceNameEdit = () => {
    setSavedAppearanceNameEdit(null);
    editSavedAppearanceNameButton.current?.focus({ preventScroll: true });
  };

  const handlePreferencesEscape = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;

    const composing = event.isComposing || event.keyCode === 229;
    const nameEditor = savedAppearanceNameInput.current?.form;
    if (nameEditor?.contains(nameEditor.ownerDocument.activeElement)) {
      event.preventDefault();
      if (!composing && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        closeSavedAppearanceNameEdit();
      }
      return;
    }

    // A held Escape should not dismiss Preferences after the editor returns focus to its opener.
    if (event.repeat && event.target === editSavedAppearanceNameButton.current) {
      event.preventDefault();
      return;
    }

    if (event.target !== settingsFilterInput.current) return;
    if (composing) {
      // Keep Radix from dismissing Preferences while the filter is composing text.
      event.preventDefault();
      return;
    }
    if (settingsFilter) {
      event.preventDefault();
      clearSettingsFilter();
    }
  };

  const openSavedAppearanceNameEdit = () => {
    if (savedAppearanceNameEdit) {
      closeSavedAppearanceNameEdit();
      return;
    }
    const stored = refreshSavedAppearance();
    if (stored.status === "saved") setSavedAppearanceNameEdit({ original: stored, draft: stored.name });
  };

  const saveSavedAppearanceName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!savedAppearanceNameEdit) return;
    const { original, draft } = savedAppearanceNameEdit;
    const name = draft.trim();
    if (name.length > MAX_SAVED_APPEARANCE_NAME_LENGTH) return;

    const latest = refreshSavedAppearance();
    if (latest.status !== "saved" || !sameSavedAppearanceRevision(latest, original)) {
      if (latest.status === "saved") closeSavedAppearanceNameEdit();
      toast.error("Saved appearance changed. Reopen the name editor to try again.");
      return;
    }
    if (name !== latest.name) {
      // Older clients include trailing whitespace. Keep their later writes distinct from this named snapshot.
      const text = name ? latest.text.trimEnd() : latest.text;
      let normalized = false;
      try {
        if (text !== latest.text) {
          window.localStorage.setItem(SAVED_APPEARANCE_KEY, text);
          normalized = true;
        }
        writeSavedAppearanceMetadata(text, { savedAt: latest.savedAt, name });
      } catch {
        if (normalized) {
          try {
            if (window.localStorage.getItem(SAVED_APPEARANCE_KEY) === text) {
              window.localStorage.setItem(SAVED_APPEARANCE_KEY, latest.text);
            }
          } catch {
            // The normalized snapshot still contains the same preferences.
          }
          refreshSavedAppearance();
        }
        toast.error("Could not save the appearance name in this browser.");
        return;
      }
      setStoredAppearance({ ...latest, text, name });
      setSavedAppearanceUndo(null);
      toast.success(name ? "Saved appearance named." : "Saved appearance name removed.");
    }
    closeSavedAppearanceNameEdit();
  };

  const saveCurrentAppearance = () => {
    // Older tabs include a trailing newline when saving. Keep their writes distinct from dated saves.
    const text = serializeAppearanceFile(appearance).trimEnd();
    const settings = parseSavedAppearance(text);
    if (!settings) {
      toast.error("Could not save the current appearance.");
      return;
    }
    const unavailableMessage = "Could not save appearance in this browser.";
    const latest = getUnchangedSavedAppearance(unavailableMessage);
    if (!latest) return;
    try {
      window.localStorage.setItem(SAVED_APPEARANCE_KEY, text);
    } catch {
      toast.error(unavailableMessage);
      return;
    }
    let metadata: SavedAppearanceMetadata = { savedAt: new Date(), name: latest.status === "saved" ? latest.name : "" };
    try {
      writeSavedAppearanceMetadata(text, metadata);
    } catch {
      // An unchanged snapshot may still match older metadata after a failed write.
      removeSavedAppearanceMetadata();
      metadata = emptySavedAppearanceMetadata;
    }
    const saved: SavedAppearance = { status: "saved", text, settings, ...metadata };
    setStoredAppearance(saved);
    setSavedAppearanceUndo((undo) => {
      if (latest.status !== "saved") return null;
      if (!sameAppearance(latest.settings, settings)) return { previous: latest, replacement: saved };
      return undo?.replacement && canUndoSavedAppearance(undo, latest) ? { ...undo, replacement: saved } : null;
    });
    if (latest.status === "saved") {
      setSavedAppearanceNameEdit((edit) =>
        edit && sameSavedAppearanceRevision(edit.original, latest) ? { ...edit, original: saved } : edit,
      );
    }
    if (importReview?.origin === "saved") {
      setImportReview(null);
      saveAppearanceButton.current?.focus();
    }
    toast.success("Current appearance saved.");
  };

  const reviewSavedAppearance = (action: "open" | "refresh") => {
    const stored = refreshSavedAppearance();
    if (stored.status !== "saved") {
      toast.error("Could not read saved appearance.");
      return;
    }
    if (action === "refresh" && !getSavedReviewNotice(importReview, stored)) return;

    invalidateFileRead();
    appearanceReview.resetSelection();
    setImportReview({ origin: "saved", settings: stored.settings });
  };

  const removeSavedAppearance = () => {
    const unavailableMessage = "Could not remove saved appearance.";
    const latest = getUnchangedSavedAppearance(unavailableMessage);
    if (!latest) return;
    try {
      window.localStorage.removeItem(SAVED_APPEARANCE_KEY);
    } catch {
      toast.error(unavailableMessage);
      return;
    }
    removeSavedAppearanceMetadata();
    setStoredAppearance({ status: "empty" });
    setShowSavedDifferencesOnly(false);
    setSavedAppearanceUndo(latest.status === "saved" ? { previous: latest, replacement: null } : null);
    setSavedAppearanceNameEdit(null);
    if (importReview?.origin === "saved") setImportReview(null);
    saveAppearanceButton.current?.focus();
    toast.success("Saved appearance removed.");
  };

  const undoSavedAppearanceChange = () => {
    if (!savedAppearanceUndo) return;
    const unavailableMessage = "Could not restore saved appearance in this browser.";
    const changedMessage = "Saved appearance changed. Undo is no longer available.";
    const latest = refreshSavedAppearance();
    if (!canUndoSavedAppearance(savedAppearanceUndo, latest)) {
      toast.error(latest.status === "unavailable" ? unavailableMessage : changedMessage);
      return;
    }

    const { previous, replacement } = savedAppearanceUndo;
    const { text, savedAt, name } = previous;
    const hasMetadata = Boolean(savedAt || name);
    let previousMetadata: string | null = null;
    let snapshotWritten = false;
    try {
      const storage = window.localStorage;
      const restoreMetadata = hasMetadata || replacement !== null;
      previousMetadata = restoreMetadata ? storage.getItem(SAVED_APPEARANCE_METADATA_KEY) : null;
      if (!canUndoSavedAppearance(savedAppearanceUndo, readSavedAppearance())) {
        refreshSavedAppearance();
        toast.error(changedMessage);
        return;
      }

      storage.setItem(SAVED_APPEARANCE_KEY, text);
      snapshotWritten = true;
      if (restoreMetadata) {
        if (
          storage.getItem(SAVED_APPEARANCE_METADATA_KEY) !== previousMetadata ||
          storage.getItem(SAVED_APPEARANCE_KEY) !== text
        ) {
          refreshSavedAppearance();
          toast.error(changedMessage);
          return;
        }
        if (hasMetadata) writeSavedAppearanceMetadata(text, previous);
        else if (previousMetadata !== null) storage.removeItem(SAVED_APPEARANCE_METADATA_KEY);
      }
    } catch {
      if (snapshotWritten && replacement) {
        try {
          const storage = window.localStorage;
          if (
            storage.getItem(SAVED_APPEARANCE_KEY) === text &&
            storage.getItem(SAVED_APPEARANCE_METADATA_KEY) === previousMetadata
          ) {
            storage.setItem(SAVED_APPEARANCE_KEY, replacement.text);
            snapshotWritten = false;
          }
        } catch {
          // Refresh from storage if the replacement could not be restored.
        }
      }
      if (snapshotWritten) refreshSavedAppearance();
      toast.error(snapshotWritten ? "Could not restore the saved appearance name or date." : unavailableMessage);
      return;
    }

    setStoredAppearance(previous);
    setSavedAppearanceUndo(null);
    saveAppearanceButton.current?.focus({ preventScroll: true });
    toast.success("Saved appearance restored.");
  };

  const readSavedAppearanceJson = (action: "copy" | "export") => {
    const stored = refreshSavedAppearance();
    if (stored.status === "saved") {
      return { json: serializeAppearanceFile(stored.settings), namedFilename: getNamedAppearanceFilename(stored.name) };
    }
    const readErrors = {
      empty: `No saved appearance to ${action}.`,
      invalid: "Saved appearance data is invalid.",
      unavailable: "Could not read saved appearance in this browser.",
    };
    toast.error(readErrors[stored.status]);
    return null;
  };

  const exportSavedAppearance = (namedFilename?: string) => {
    const saved = readSavedAppearanceJson("export");
    if (!saved) return;
    if (namedFilename && namedFilename !== saved.namedFilename) {
      toast.error("Saved appearance name changed. Try again.");
      return;
    }
    downloadAppearanceJson(saved.json, namedFilename ?? "superartex-saved-appearance.json");
  };

  const copySavedAppearance = async (trigger: HTMLButtonElement) => {
    const saved = readSavedAppearanceJson("copy");
    if (!saved) return;
    if (await copyText(saved.json, trigger)) {
      toast.success("Saved appearance JSON copied.");
    } else {
      toast.error("Could not copy saved appearance JSON.");
    }
  };

  const copySettings = async (trigger: HTMLButtonElement) => {
    if (await copyText(serializeAppearanceFile(appearance), trigger)) {
      toast.success("Appearance JSON copied.");
    } else {
      toast.error("Could not copy appearance JSON.");
    }
  };

  const exportVisibleSettings = () => {
    const json = serializeAppearanceChangesFile(appearance, matchingSettingKeys);
    if (json) downloadAppearanceJson(json, "superartex-appearance-filtered.json");
  };

  const copyChangedSettingsJson = async (trigger: HTMLButtonElement) => {
    if (!changedSettingsJson) return;
    if (await copyText(changedSettingsJson, trigger)) {
      toast.success("Changed appearance JSON copied.");
    } else {
      toast.error("Could not copy changed appearance JSON.");
    }
  };

  const copyChangedSettings = async (trigger: HTMLButtonElement) => {
    if (!changedSettingsText) return;
    if (await copyText(changedSettingsText, trigger)) {
      toast.success("Changed appearance settings copied.");
    } else {
      toast.error("Could not copy changed appearance settings.");
    }
  };

  const clearReplacedImportReview = () => {
    if (importReviewSection.current?.contains(document.activeElement)) importButton.current?.focus();
    setImportReview(null);
  };

  const returnFocusFromReadCancel = () => {
    const cancelButton = cancelFileImportButton.current;
    if (cancelButton && document.activeElement === cancelButton) importButton.current?.focus();
  };

  const importSettings = async (file: File) => {
    const input = importInput.current;
    if (!input || !appearanceOpen.current) return;

    const sequence = ++fileReadSequence.current;
    clearReplacedImportReview();

    let text: string | null = null;
    if (file.size <= MAX_APPEARANCE_FILE_BYTES) {
      setIsReadingImport(true);
      try {
        text = await file.text();
      } catch {
        text = null;
      }
    }
    if (sequence !== fileReadSequence.current || importInput.current !== input) return;
    setIsReadingImport(false);

    const settings = text === null ? null : parseAppearanceFile(text);
    if (!settings) {
      returnFocusFromReadCancel();
      toast.error("Choose a valid SUPERARTEX appearance JSON file.");
      return;
    }
    appearanceReview.resetSelection();
    setImportReview({ origin: "file", name: file.name, settings });
  };

  const chooseImportFile = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (file) void importSettings(file);
  };

  const allowImportDrop = (event: DragEvent<HTMLButtonElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsImportDragOver(true);
  };

  const dropImportFile = (event: DragEvent<HTMLButtonElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setIsImportDragOver(false);

    const { files } = event.dataTransfer;
    if (files.length === 1) {
      void importSettings(files[0]);
      return;
    }

    returnFocusFromReadCancel();
    invalidateFileRead();
    clearReplacedImportReview();
    toast.error(
      files.length > 1 ? "Drop one appearance JSON file at a time." : "Choose a valid SUPERARTEX appearance JSON file.",
    );
  };

  const getReviewTrigger = (origin?: AppearanceSelectionOrigin) => {
    if (origin === "defaults") return reviewDefaultsButton.current;
    return origin === "saved" ? (reviewSavedButton.current ?? saveAppearanceButton.current) : importButton.current;
  };

  const closeImportReview = () => {
    setImportReview(null);
    getReviewTrigger(importReview?.origin)?.focus();
  };

  const cancelFileImport = () => {
    invalidateFileRead();
    closeImportReview();
  };

  const applyImportReview = () => {
    if (!importReview || !appearanceReview.canApply) return;
    applyAppearanceSelection(importReview.settings, appearanceReview.selectedKeys, importReview.origin);
    closeImportReview();
  };

  const closeDefaultsReview = () => {
    setIsReviewingDefaults(false);
    reviewDefaultsButton.current?.focus();
  };

  const toggleDefaultsReview = () => {
    if (isReviewingDefaults) {
      closeDefaultsReview();
      return;
    }
    invalidateFileRead();
    defaultsReview.resetSelection();
    setIsReviewingDefaults(true);
  };

  const applyDefaultsReview = () => {
    if (!defaultsReview.selectedKeys.length) return;
    applyAppearanceSelection(PREFERENCE_DEFAULTS, defaultsReview.selectedKeys, "defaults");
    closeDefaultsReview();
  };

  const restoreDefaults = () => {
    invalidateFileRead();
    if (isDefaultAppearance) return;
    if (isReviewingDefaults) {
      restoreDefaultsButton.current?.focus({ preventScroll: true });
      setIsReviewingDefaults(false);
    }
    const sequence = ++undoSequence.current;
    setSettingChangeSnapshot(null);
    applyPreferences(PREFERENCE_DEFAULTS);
    setUndoSnapshot({ kind: "reset", appearance, sequence });
  };

  const undoAppearance = () => {
    if (!undoSnapshot || undoSnapshot.sequence !== undoSequence.current) return;
    if (!canUndoReset && !undoableAppliedKeys.length) return;

    invalidateFileRead();
    undoSequence.current++;
    const isSelection = undoSnapshot.kind === "apply";
    applyPreferences(undoSnapshot.appearance, isSelection ? undoableAppliedKeys : appearanceKeys);
    setUndoSnapshot(null);
    const focusTarget = isSelection ? getReviewTrigger(undoSnapshot.origin) : restoreDefaultsButton.current;
    focusTarget?.focus();
    toast.success("Previous appearance restored.");
  };

  return (
    <Popover
      onOpenChange={(open) => {
        appearanceOpen.current = open;
        if (open) {
          refreshSavedAppearance();
        } else {
          invalidateFileRead();
          setImportReview(null);
          setIsReviewingDefaults(false);
          setSavedAppearanceNameEdit(null);
          setSavedAppearanceUndo(null);
          setIsImportDragOver(false);
          setSettingsFilter("");
          setSettingsGroup("all");
          setMatchCurrentOptions(false);
          setShowChangedOnly(false);
          setShowSavedDifferencesOnly(false);
          filterJumpTarget.current = null;
          focusAfterSelect.current = null;
          focusAfterSettingChange.current = null;
        }
      }}
    >
      <input
        ref={importInput}
        type="file"
        accept=".json,application/json"
        onChange={(event) => chooseImportFile(event.currentTarget)}
        hidden
      />
      <PopoverTrigger asChild>
        <Button size="icon" variant="ghost" className="text-muted-foreground" aria-label="Appearance settings">
          <Settings />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) overflow-y-auto"
        aria-labelledby={`${appearanceId}-title`}
        onEscapeKeyDown={handlePreferencesEscape}
        onKeyDown={handleSettingsFindShortcut}
        onKeyDownCapture={preventFilterJumpRepeat}
        onKeyUpCapture={(event) => {
          if (event.key === filterJumpTarget.current?.key) filterJumpTarget.current = null;
        }}
        onBlurCapture={(event) => {
          if (event.target === filterJumpTarget.current?.control) filterJumpTarget.current = null;
        }}
      >
        <div className="flex flex-col gap-5">
          <div className="space-y-1.5">
            <h4 id={`${appearanceId}-title`} className="font-medium text-sm leading-none">
              Preferences
            </h4>
            <p className="text-muted-foreground text-xs">Customize your dashboard layout preferences.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${appearanceId}-filter`} className="font-medium text-xs">
              Filter settings
            </Label>
            <div className="relative">
              <Input
                ref={settingsFilterInput}
                id={`${appearanceId}-filter`}
                type="search"
                autoComplete="off"
                placeholder="Name or option"
                className="appearance-none pe-9 [&::-webkit-search-cancel-button]:hidden"
                value={settingsFilter}
                aria-describedby={filterJumpHintId}
                aria-keyshortcuts={filterJumpHintId ? "Control+F Meta+F ArrowDown ArrowUp" : "Control+F Meta+F"}
                title={filterJumpHintId ? `Ctrl+F or Command+F. ${filterJumpHint}` : "Ctrl+F or Command+F"}
                onChange={(event) => setSettingsFilter(event.currentTarget.value)}
                onKeyDown={handleSettingsFilterKeyDown}
              />
              {settingsFilter && (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="absolute inset-e-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                  aria-label="Clear filter"
                  title="Clear filter"
                  onClick={clearSettingsFilter}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
            {filterJumpHintId && (
              <span id={filterJumpHintId} className="sr-only">
                {filterJumpHint}
              </span>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Label htmlFor={`${appearanceId}-settings-group`} className="font-medium text-xs">
                Settings group
              </Label>
              <NativeSelect
                id={`${appearanceId}-settings-group`}
                size="sm"
                className="max-w-full **:data-[slot=native-select]:text-xs"
                value={settingsGroup}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (Object.hasOwn(appearanceGroupLabels, value)) setSettingsGroup(value as AppearanceGroup);
                }}
              >
                {Object.entries(appearanceGroupLabels).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <Checkbox
                id={`${appearanceId}-current-options-only`}
                ref={currentOptionsOnlyFilter}
                checked={matchCurrentOptions}
                onCheckedChange={(checked) => setMatchCurrentOptions(checked === true)}
              />
              <Label htmlFor={`${appearanceId}-current-options-only`} className="font-medium text-xs">
                Match current options only
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${appearanceId}-changed-only`}
                ref={changedOnlyFilter}
                checked={showChangedOnly}
                onCheckedChange={(checked) => setShowChangedOnly(checked === true)}
              />
              <Label htmlFor={`${appearanceId}-changed-only`} className="font-medium text-xs">
                Show changed settings only
              </Label>
            </div>
            {storedAppearance.status === "saved" && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${appearanceId}-saved-differences-only`}
                  ref={savedDifferencesFilter}
                  checked={showSavedDifferencesOnly}
                  onCheckedChange={(checked) => setShowSavedDifferencesOnly(checked === true)}
                />
                <Label htmlFor={`${appearanceId}-saved-differences-only`} className="font-medium text-xs">
                  Show settings different from saved appearance
                </Label>
              </div>
            )}
            <div className={filtersActive ? "flex flex-wrap items-center justify-between gap-1" : "sr-only"}>
              <p role="status" className="text-muted-foreground text-xs">
                {filtersActive && (
                  <>
                    {matchingSettingsCount} of {appearanceKeys.length} settings
                    {matchingSettingsCount === 0 && (
                      <>
                        . <span>{emptyMessage}</span>
                      </>
                    )}
                  </>
                )}
              </p>
              {filtersActive && (
                <div className="flex flex-wrap gap-1">
                  {activeFilterCount > 1 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        clearSettingsFilter();
                        setSettingsGroup("all");
                        setMatchCurrentOptions(false);
                        setShowChangedOnly(false);
                        setShowSavedDifferencesOnly(false);
                      }}
                    >
                      Clear filters
                    </Button>
                  )}
                  <Button
                    ref={exportVisibleSettingsButton}
                    type="button"
                    size="xs"
                    variant="outline"
                    className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                    aria-disabled={matchingSettingsCount === 0}
                    title="Download the current values of the visible settings"
                    onClick={exportVisibleSettings}
                  >
                    Export visible settings JSON
                  </Button>
                </div>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="link"
              className="h-auto min-h-7 max-w-full whitespace-normal px-0"
              aria-controls={`${appearanceId}-backups`}
              onClick={() => backupsHeading.current?.focus()}
            >
              Go to imports and backups
            </Button>
          </div>
          <div className={undoableSettingChange ? "flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
            <p role="status" className="text-muted-foreground text-xs">
              {undoableSettingChange &&
                `${appearanceLabels[undoableSettingChange.key]} ${undoableSettingChange.source === "saved" ? "set to its saved value" : "reset to default"}.`}
            </p>
            {undoableSettingChange && (
              <Button type="button" size="xs" variant="outline" onClick={undoSettingChange}>
                {undoableSettingChange.source === "saved" ? "Undo using saved value" : "Undo setting reset"}
              </Button>
            )}
          </div>
          <div
            ref={settingsRows}
            className="space-y-3 **:data-[slot=toggle-group]:w-full **:data-[slot=toggle-group-item]:flex-1 **:data-[slot=toggle-group-item]:text-xs"
          >
            <div className="space-y-1" data-appearance-setting="theme_preset" hidden={!matchesFilter("theme_preset")}>
              {renderSettingHeading(
                "theme_preset",
                `${appearanceId}-theme-preset-label`,
                `${appearanceId}-theme-preset`,
              )}
              <Select value={themePreset} onValueChange={onThemePresetChange}>
                <SelectTrigger
                  id={`${appearanceId}-theme-preset`}
                  aria-describedby={getSavedValueDescriptionId("theme_preset")}
                  size="sm"
                  className="w-full text-xs"
                >
                  <SelectValue placeholder="Preset">
                    {selectedPreset && (
                      <>
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: selectedPreset.primary[resolvedThemeMode] }}
                        />
                        {selectedPreset.label}
                      </>
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent
                  aria-labelledby={`${appearanceId}-theme-preset-label`}
                  data-appearance-setting="theme_preset"
                  onCloseAutoFocus={(event) => restoreFocusAfterSelect("theme_preset", event)}
                >
                  <p aria-hidden="true" className="px-2 pt-1.5 text-muted-foreground text-xs">
                    Light / dark previews
                  </p>
                  <SelectGroup>
                    {THEME_PRESET_OPTIONS.map((preset) => (
                      <SelectItem key={preset.value} className="text-xs" value={preset.value}>
                        <span aria-hidden="true" className="inline-flex shrink-0 gap-1">
                          {(["light", "dark"] as const).map((mode) => (
                            <span
                              key={mode}
                              title={mode === "light" ? "Light mode" : "Dark mode"}
                              className="flex h-4 w-5 items-center justify-center rounded-sm border"
                              style={{ backgroundColor: preset.background[mode] }}
                            >
                              <span className="size-2 rounded-full" style={{ backgroundColor: preset.primary[mode] }} />
                            </span>
                          ))}
                        </span>
                        {preset.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1" data-appearance-setting="font" hidden={!matchesFilter("font")}>
              {renderSettingHeading("font", `${appearanceId}-font-label`, `${appearanceId}-font`)}
              <Select value={font} onValueChange={onFontChange}>
                <SelectTrigger
                  id={`${appearanceId}-font`}
                  aria-describedby={getSavedValueDescriptionId("font")}
                  size="sm"
                  className="w-full text-xs"
                >
                  <SelectValue placeholder="Select font" />
                </SelectTrigger>
                <SelectContent
                  aria-labelledby={`${appearanceId}-font-label`}
                  data-appearance-setting="font"
                  onCloseAutoFocus={(event) => restoreFocusAfterSelect("font", event)}
                >
                  <SelectGroup>
                    {fontOptions.map((font) => (
                      <SelectItem key={font.key} className="text-xs" value={font.key}>
                        {font.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1" data-appearance-setting="ui_scale" hidden={!matchesFilter("ui_scale")}>
              {renderSettingHeading("ui_scale", `${appearanceId}-ui-scale-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-ui-scale-label`}
                aria-describedby={getSavedValueDescriptionId("ui_scale")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={uiScale}
                onValueChange={onUiScaleChange}
              >
                {UI_SCALE_OPTIONS.map(({ label, value }) => (
                  <ToggleGroupItem key={value} value={value}>
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <div className="space-y-1" data-appearance-setting="motion" hidden={!matchesFilter("motion")}>
              {renderSettingHeading("motion", `${appearanceId}-motion-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-motion-label`}
                aria-describedby={getSettingDescriptionIds("motion", systemMotionDescriptionId)}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={motion}
                onValueChange={onMotionChange}
              >
                {MOTION_OPTIONS.map(({ label, value }) => (
                  <ToggleGroupItem key={value} value={value}>
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {systemMotionDescriptionId && (
                <SystemPreferenceDescription id={systemMotionDescriptionId} setting="motion" />
              )}
            </div>

            <div className="space-y-1" data-appearance-setting="focus_outline" hidden={!matchesFilter("focus_outline")}>
              {renderSettingHeading("focus_outline", `${appearanceId}-focus-outline-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-focus-outline-label`}
                aria-describedby={getSettingDescriptionIds("focus_outline", systemFocusDescriptionId)}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={focusOutline}
                onValueChange={onFocusOutlineChange}
              >
                {FOCUS_OUTLINE_OPTIONS.map(({ label, value }) => (
                  <ToggleGroupItem key={value} value={value}>
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {systemFocusDescriptionId && (
                <SystemPreferenceDescription id={systemFocusDescriptionId} setting="focus_outline" />
              )}
            </div>

            <div className="space-y-1" data-appearance-setting="theme_mode" hidden={!matchesFilter("theme_mode")}>
              {renderSettingHeading("theme_mode", `${appearanceId}-theme-mode-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-theme-mode-label`}
                aria-describedby={getSavedValueDescriptionId("theme_mode")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={themeMode}
                onValueChange={onThemeModeChange}
              >
                <ToggleGroupItem value="light" aria-label="Toggle light">
                  Light
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" aria-label="Toggle dark">
                  Dark
                </ToggleGroupItem>
                <ToggleGroupItem value="system" aria-label="Toggle system">
                  System
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div
              className="space-y-1"
              data-appearance-setting="content_layout"
              hidden={!matchesFilter("content_layout")}
            >
              {renderSettingHeading("content_layout", `${appearanceId}-page-layout-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-page-layout-label`}
                aria-describedby={getSavedValueDescriptionId("content_layout")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={contentLayout}
                onValueChange={onContentLayoutChange}
              >
                <ToggleGroupItem value="centered" aria-label="Toggle centered">
                  Centered
                </ToggleGroupItem>
                <ToggleGroupItem value="full-width" aria-label="Toggle full-width">
                  Full Width
                </ToggleGroupItem>
                <ToggleGroupItem value="narrow" aria-label="Toggle narrow">
                  Narrow
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1" data-appearance-setting="navbar_style" hidden={!matchesFilter("navbar_style")}>
              {renderSettingHeading("navbar_style", `${appearanceId}-navbar-behavior-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-navbar-behavior-label`}
                aria-describedby={getSavedValueDescriptionId("navbar_style")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={navbarStyle}
                onValueChange={onNavbarStyleChange}
              >
                <ToggleGroupItem value="sticky" aria-label="Toggle sticky">
                  Sticky
                </ToggleGroupItem>
                <ToggleGroupItem value="scroll" aria-label="Toggle scroll">
                  Scroll
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div
              className="space-y-1"
              data-appearance-setting="sidebar_variant"
              hidden={!matchesFilter("sidebar_variant")}
            >
              {renderSettingHeading("sidebar_variant", `${appearanceId}-sidebar-style-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-sidebar-style-label`}
                aria-describedby={getSavedValueDescriptionId("sidebar_variant")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={variant}
                onValueChange={onSidebarStyleChange}
              >
                <ToggleGroupItem value="inset" aria-label="Toggle inset">
                  Inset
                </ToggleGroupItem>
                <ToggleGroupItem value="sidebar" aria-label="Toggle sidebar">
                  Sidebar
                </ToggleGroupItem>
                <ToggleGroupItem value="floating" aria-label="Toggle floating">
                  Floating
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div
              className="space-y-1"
              data-appearance-setting="sidebar_collapsible"
              hidden={!matchesFilter("sidebar_collapsible")}
            >
              {renderSettingHeading("sidebar_collapsible", `${appearanceId}-sidebar-collapse-mode-label`)}
              <ToggleGroup
                aria-labelledby={`${appearanceId}-sidebar-collapse-mode-label`}
                aria-describedby={getSavedValueDescriptionId("sidebar_collapsible")}
                size="sm"
                spacing={0}
                variant="outline"
                type="single"
                value={collapsible}
                onValueChange={onSidebarCollapseModeChange}
              >
                <ToggleGroupItem value="icon" aria-label="Toggle icon">
                  Icon
                </ToggleGroupItem>
                <ToggleGroupItem value="offcanvas" aria-label="Toggle offcanvas">
                  OffCanvas
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          <section
            id={`${appearanceId}-backups`}
            aria-labelledby={`${appearanceId}-backups-title`}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <h5
                ref={backupsHeading}
                id={`${appearanceId}-backups-title`}
                tabIndex={-1}
                className="font-medium text-sm"
              >
                Imports and backups
              </h5>
              <Button
                type="button"
                size="sm"
                variant="link"
                className="h-auto min-h-7 max-w-full whitespace-normal px-0"
                onClick={() => settingsFilterInput.current?.focus()}
              >
                Back to settings
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                onClick={() =>
                  downloadAppearanceJson(serializeAppearanceFile(appearance), "superartex-appearance.json")
                }
              >
                Export JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                onClick={(event) => void copySettings(event.currentTarget)}
              >
                Copy JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                disabled={!changedSettingsJson}
                onClick={() => {
                  if (changedSettingsJson)
                    downloadAppearanceJson(changedSettingsJson, "superartex-appearance-changes.json");
                }}
              >
                Export changed JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                disabled={!changedSettingsJson}
                onClick={(event) => void copyChangedSettingsJson(event.currentTarget)}
              >
                Copy changed JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                disabled={!changedSettingsText}
                onClick={(event) => void copyChangedSettings(event.currentTarget)}
              >
                Copy changed settings
              </Button>
            </div>
            <Button
              ref={importButton}
              type="button"
              size="sm"
              variant="outline"
              className="h-auto min-h-9 w-full flex-wrap gap-x-1.5 gap-y-0 whitespace-normal border-dashed py-1.5 data-[drag-over]:border-primary data-[drag-over]:bg-muted"
              aria-label="Import JSON"
              aria-describedby={`${appearanceId}-drop-help`}
              data-appearance-import-drop=""
              data-drag-over={isImportDragOver || undefined}
              onClick={() => importInput.current?.click()}
              onDragOver={allowImportDrop}
              onDragLeave={() => setIsImportDragOver(false)}
              onDrop={dropImportFile}
            >
              <span className="pointer-events-none">Import JSON</span>
              <span id={`${appearanceId}-drop-help`} className="pointer-events-none text-muted-foreground text-xs">
                or drop one JSON file here
              </span>
            </Button>
            <div className={isReadingImport ? "flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
              <p role="status" className="text-muted-foreground text-xs">
                {isReadingImport ? "Reading Appearance JSON…" : ""}
              </p>
              {isReadingImport && (
                <Button
                  ref={cancelFileImportButton}
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="text-muted-foreground"
                  onClick={cancelFileImport}
                >
                  Cancel file import
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                ref={saveAppearanceButton}
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                onClick={saveCurrentAppearance}
              >
                {savedAppearanceStatus === "saved" ? "Update saved appearance" : "Save current appearance"}
              </Button>
              {savedAppearanceUndo && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-saved-appearance-action="undo"
                  onClick={undoSavedAppearanceChange}
                >
                  {savedAppearanceUndo.replacement ? "Undo saved appearance update" : "Undo saved appearance removal"}
                </Button>
              )}
              {savedAppearanceStatus === "saved" && (
                <>
                  <Button
                    ref={reviewSavedButton}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="grow"
                    data-saved-appearance-action="saved"
                    onClick={() => reviewSavedAppearance("open")}
                  >
                    Review saved appearance
                  </Button>
                  <Button
                    ref={exportSavedButton}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="grow"
                    data-saved-appearance-action="saved"
                    onClick={() => exportSavedAppearance()}
                  >
                    Export saved appearance JSON
                  </Button>
                  {namedAppearanceFilename && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-7 grow whitespace-normal"
                      data-saved-appearance-action="named-export"
                      onClick={() => exportSavedAppearance(namedAppearanceFilename)}
                    >
                      Export JSON with name in filename
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="grow"
                    data-saved-appearance-action="saved"
                    onClick={(event) => void copySavedAppearance(event.currentTarget)}
                  >
                    Copy saved appearance JSON
                  </Button>
                  <Button
                    ref={editSavedAppearanceNameButton}
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-expanded={isEditingSavedAppearanceName}
                    aria-controls={isEditingSavedAppearanceName ? `${appearanceId}-saved-name-editor` : undefined}
                    data-saved-appearance-action="saved"
                    onClick={openSavedAppearanceNameEdit}
                  >
                    {storedAppearance.name ? "Edit saved appearance name" : "Name saved appearance"}
                  </Button>
                </>
              )}
              {(savedAppearanceStatus === "saved" || savedAppearanceStatus === "invalid") && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-saved-appearance-action="stored"
                  onClick={removeSavedAppearance}
                >
                  Remove saved appearance
                </Button>
              )}
              {storedAppearance.status === "saved" && storedAppearance.name && (
                <p className="wrap-anywhere basis-full font-medium text-sm">{storedAppearance.name}</p>
              )}
              {storedAppearance.status === "saved" && savedAppearanceNameEdit && (
                <form
                  id={`${appearanceId}-saved-name-editor`}
                  className="basis-full space-y-2"
                  onSubmit={saveSavedAppearanceName}
                >
                  <Label htmlFor={`${appearanceId}-saved-name`}>Saved appearance name</Label>
                  <Input
                    ref={savedAppearanceNameInput}
                    id={`${appearanceId}-saved-name`}
                    autoComplete="off"
                    maxLength={MAX_SAVED_APPEARANCE_NAME_LENGTH}
                    value={savedAppearanceNameEdit.draft}
                    data-saved-appearance-action="saved"
                    onChange={(event) =>
                      setSavedAppearanceNameEdit({ ...savedAppearanceNameEdit, draft: event.currentTarget.value })
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" size="sm" data-saved-appearance-action="saved">
                      Save name
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-saved-appearance-action="saved"
                      onClick={closeSavedAppearanceNameEdit}
                    >
                      Cancel name edit
                    </Button>
                  </div>
                </form>
              )}
              {storedAppearance.status === "saved" && storedAppearance.savedAt && (
                <p className="basis-full text-muted-foreground text-xs">
                  Saved on{" "}
                  <time dateTime={storedAppearance.savedAt.toISOString()}>
                    {storedAppearance.savedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}
                  </time>
                </p>
              )}
              {savedAppearanceStatus === "invalid" && (
                <p role="status" className="basis-full text-muted-foreground text-xs">
                  Saved appearance data is invalid.
                </p>
              )}
            </div>
            {importReview ? (
              <section
                ref={importReviewSection}
                aria-labelledby={`${appearanceId}-import-review`}
                className="space-y-2"
              >
                <h5
                  ref={importReviewHeading}
                  id={`${appearanceId}-import-review`}
                  tabIndex={-1}
                  className="font-medium"
                >
                  {importReview.origin === "saved" ? "Review saved appearance" : "Review appearance import"}
                </h5>
                {importReview.origin === "file" && (
                  <p className="wrap-anywhere text-muted-foreground text-xs">{importReview.name}</p>
                )}
                {importReview.origin === "saved" && (
                  <>
                    <p role="status" className={savedReviewNotice ? "text-muted-foreground text-xs" : "sr-only"}>
                      {savedReviewNotice}
                    </p>
                    {savedAppearanceStatus === "saved" && savedReviewNotice && (
                      <Button
                        ref={reviewLatestSavedButton}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-auto min-h-7 max-w-full whitespace-normal py-1"
                        onClick={() => reviewSavedAppearance("refresh")}
                      >
                        Review latest saved appearance
                      </Button>
                    )}
                  </>
                )}
                <AppearanceChangesPreview review={appearanceReview} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={closeImportReview}>
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={applyImportReview} disabled={!appearanceReview.canApply}>
                    Apply settings
                  </Button>
                </div>
              </section>
            ) : (
              <PasteAppearanceJson
                appearance={appearance}
                onOpen={invalidateFileRead}
                onApply={applyAppearanceSelection}
              />
            )}
            {undoableAppliedKeys.length > 0 && !canUndoSelectedReset && (
              <Button type="button" size="sm" variant="outline" className="w-full" onClick={undoAppearance}>
                Undo import
              </Button>
            )}
          </section>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button
                ref={reviewDefaultsButton}
                type="button"
                size="sm"
                variant="outline"
                className="grow text-xs"
                aria-expanded={isReviewingDefaults}
                aria-controls={isReviewingDefaults ? `${appearanceId}-defaults-review` : undefined}
                onClick={toggleDefaultsReview}
              >
                Review defaults
              </Button>
              <Button
                ref={restoreDefaultsButton}
                type="button"
                size="sm"
                variant="outline"
                className="grow text-xs"
                onClick={restoreDefaults}
              >
                Restore Defaults
              </Button>
            </div>
            {isReviewingDefaults && (
              <section
                id={`${appearanceId}-defaults-review`}
                aria-labelledby={`${appearanceId}-defaults-review-title`}
                className="space-y-2"
              >
                <h5
                  ref={defaultsReviewHeading}
                  id={`${appearanceId}-defaults-review-title`}
                  tabIndex={-1}
                  className="font-medium"
                >
                  Review appearance defaults
                </h5>
                <AppearanceChangesPreview review={defaultsReview} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={closeDefaultsReview}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={applyDefaultsReview}
                    disabled={!defaultsReview.selectedKeys.length}
                  >
                    Restore selected defaults
                  </Button>
                </div>
              </section>
            )}
            {canUndoSelectedReset && (
              <Button type="button" size="sm" variant="outline" className="w-full" onClick={undoAppearance}>
                Undo selected reset
              </Button>
            )}
            <div className={canUndoReset ? "mt-2 flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
              <p role="status" className="text-muted-foreground text-xs">
                {canUndoReset && "Appearance reset to defaults."}
              </p>
              {canUndoReset && (
                <Button type="button" size="sm" variant="outline" onClick={undoAppearance}>
                  Undo reset
                </Button>
              )}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
