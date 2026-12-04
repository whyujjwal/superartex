"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Settings } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type FontKey, fontOptions } from "@/lib/fonts/registry";
import {
  type ImportedAppearanceSettings,
  MAX_APPEARANCE_FILE_BYTES,
  parseAppearanceFile,
  serializeAppearanceFile,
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

import { AppearanceChangesPreview } from "./appearance-changes-preview";
import { appearanceLabels } from "./appearance-labels";
import { PasteAppearanceJson } from "./paste-appearance-json";

const appearanceKeys = Object.keys(PREFERENCE_DEFAULTS) as PreferenceKey[];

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
  const appearanceOpen = useRef(false);
  const importInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const importReviewHeading = useRef<HTMLHeadingElement>(null);
  const fileReadSequence = useRef(0);
  const resetSequence = useRef(0);
  const restoreDefaultsButton = useRef<HTMLButtonElement>(null);
  const [settingsFilter, setSettingsFilter] = useState("");
  const [importReview, setImportReview] = useState<{ name: string; settings: ImportedAppearanceSettings } | null>(null);
  const [resetSnapshot, setResetSnapshot] = useState<{ appearance: PreferenceValueMap; sequence: number } | null>(null);
  const isDefaultAppearance = appearanceKeys.every((key) => appearance[key] === PREFERENCE_DEFAULTS[key]);
  const canUndoReset = resetSnapshot !== null && isDefaultAppearance;
  const filter = settingsFilter.trim().toLowerCase();
  const matchesFilter = (label: string) => label.toLowerCase().includes(filter);
  const hasMatchingSettings = Object.values(appearanceLabels).some(matchesFilter);

  useEffect(() => {
    if (!isDefaultAppearance) setResetSnapshot(null);
  }, [isDefaultAppearance]);

  useEffect(() => {
    if (importReview) importReviewHeading.current?.focus();
  }, [importReview]);

  const onThemePresetChange = (preset: ThemePreset) => {
    applyThemePreset(preset);
    setThemePreset(preset);
    void persistPreference("theme_preset", preset);
  };

  const onThemeModeChange = (mode: ThemeMode | "") => {
    if (!mode) return;
    setThemeMode(mode);
    void persistPreference("theme_mode", mode);
  };

  const onContentLayoutChange = (layout: ContentLayout | "") => {
    if (!layout) return;
    applyContentLayout(layout);
    setContentLayout(layout);
    void persistPreference("content_layout", layout);
  };

  const onNavbarStyleChange = (style: NavbarStyle | "") => {
    if (!style) return;
    applyNavbarStyle(style);
    setNavbarStyle(style);
    void persistPreference("navbar_style", style);
  };

  const onSidebarStyleChange = (value: SidebarVariant | "") => {
    if (!value) return;
    setSidebarVariant(value);
    applySidebarVariant(value);
    void persistPreference("sidebar_variant", value);
  };

  const onSidebarCollapseModeChange = (value: SidebarCollapsible | "") => {
    if (!value) return;
    setSidebarCollapsible(value);
    applySidebarCollapsible(value);
    void persistPreference("sidebar_collapsible", value);
  };

  const onFontChange = (value: FontKey | "") => {
    if (!value) return;
    applyFont(value);
    setFont(value);
    void persistPreference("font", value);
  };

  const onUiScaleChange = (scale: UiScale | "") => {
    if (!scale) return;
    applyUiScale(scale);
    setUiScale(scale);
    void persistPreference("ui_scale", scale);
  };

  const onMotionChange = (value: MotionPreference | "") => {
    if (!value) return;
    applyMotion(value);
    setMotion(value);
    void persistPreference("motion", value);
  };

  const onFocusOutlineChange = (value: FocusOutline | "") => {
    if (!value) return;
    applyFocusOutline(value);
    setFocusOutline(value);
    void persistPreference("focus_outline", value);
  };

  const applyPreferences = (settings: ImportedAppearanceSettings) => {
    onThemePresetChange(settings.theme_preset);
    onThemeModeChange(settings.theme_mode);
    onContentLayoutChange(settings.content_layout);
    onNavbarStyleChange(settings.navbar_style);
    onSidebarStyleChange(settings.sidebar_variant);
    onSidebarCollapseModeChange(settings.sidebar_collapsible);
    onFontChange(settings.font);
    onUiScaleChange(settings.ui_scale);
    if (settings.motion) onMotionChange(settings.motion);
    if (settings.focus_outline) onFocusOutlineChange(settings.focus_outline);
  };

  const applyImportedSettings = (settings: ImportedAppearanceSettings) => {
    fileReadSequence.current++;
    resetSequence.current++;
    setResetSnapshot(null);
    applyPreferences(settings);
    toast.success("Appearance imported.");
  };

  const exportSettings = () => {
    const text = serializeAppearanceFile(appearance);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "superartex-appearance.json";
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const copySettings = async (trigger: HTMLButtonElement) => {
    if (await copyText(serializeAppearanceFile(appearance), trigger)) {
      toast.success("Appearance JSON copied.");
    } else {
      toast.error("Could not copy appearance JSON.");
    }
  };

  const importSettings = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = "";
    if (!file || !appearanceOpen.current) return;

    const sequence = ++fileReadSequence.current;
    setImportReview(null);
    const text = file.size <= MAX_APPEARANCE_FILE_BYTES ? await file.text().catch(() => null) : null;
    if (sequence !== fileReadSequence.current || importInput.current !== input) return;

    const settings = text === null ? null : parseAppearanceFile(text);
    if (!settings) {
      toast.error("Choose a valid SUPERARTEX appearance JSON file.");
      return;
    }
    setImportReview({ name: file.name, settings });
  };

  const closeImportReview = () => {
    setImportReview(null);
    importButton.current?.focus();
  };

  const applyFileImport = () => {
    if (!importReview) return;
    applyImportedSettings(importReview.settings);
    closeImportReview();
  };

  const restoreDefaults = () => {
    fileReadSequence.current++;
    const previousSequence = resetSequence.current;
    const sequence = ++resetSequence.current;
    applyPreferences(PREFERENCE_DEFAULTS);
    setResetSnapshot((snapshot) => {
      if (!isDefaultAppearance) return { appearance, sequence };
      if (snapshot?.sequence === previousSequence) return { ...snapshot, sequence };
      return null;
    });
  };

  const undoReset = () => {
    if (!canUndoReset || resetSnapshot.sequence !== resetSequence.current) return;
    fileReadSequence.current++;
    resetSequence.current++;
    applyPreferences(resetSnapshot.appearance);
    setResetSnapshot(null);
    restoreDefaultsButton.current?.focus();
    toast.success("Previous appearance restored.");
  };

  return (
    <Popover
      onOpenChange={(open) => {
        appearanceOpen.current = open;
        if (!open) {
          fileReadSequence.current++;
          setImportReview(null);
          setSettingsFilter("");
        }
      }}
    >
      <input
        ref={importInput}
        type="file"
        accept=".json,application/json"
        onChange={(event) => void importSettings(event.currentTarget)}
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
            <Input
              id={`${appearanceId}-filter`}
              type="search"
              autoComplete="off"
              value={settingsFilter}
              onChange={(event) => setSettingsFilter(event.currentTarget.value)}
            />
          </div>
          <div className="space-y-3 **:data-[slot=toggle-group]:w-full **:data-[slot=toggle-group-item]:flex-1 **:data-[slot=toggle-group-item]:text-xs">
            <p role="status" className={hasMatchingSettings ? "sr-only" : "text-muted-foreground text-sm"}>
              {!hasMatchingSettings && "No appearance settings match."}
            </p>
            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.theme_preset)}>
              <Label
                id={`${appearanceId}-theme-preset-label`}
                htmlFor={`${appearanceId}-theme-preset`}
                className="font-medium text-xs"
              >
                {appearanceLabels.theme_preset}
              </Label>
              <Select value={themePreset} onValueChange={onThemePresetChange}>
                <SelectTrigger id={`${appearanceId}-theme-preset`} size="sm" className="w-full text-xs">
                  <SelectValue placeholder="Preset" />
                </SelectTrigger>
                <SelectContent aria-labelledby={`${appearanceId}-theme-preset-label`}>
                  <SelectGroup>
                    {THEME_PRESET_OPTIONS.map((preset) => (
                      <SelectItem key={preset.value} className="text-xs" value={preset.value}>
                        <span
                          className="size-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              (resolvedThemeMode ?? "light") === "dark" ? preset.primary.dark : preset.primary.light,
                          }}
                        />
                        {preset.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.font)}>
              <Label id={`${appearanceId}-font-label`} htmlFor={`${appearanceId}-font`} className="font-medium text-xs">
                {appearanceLabels.font}
              </Label>
              <Select value={font} onValueChange={onFontChange}>
                <SelectTrigger id={`${appearanceId}-font`} size="sm" className="w-full text-xs">
                  <SelectValue placeholder="Select font" />
                </SelectTrigger>
                <SelectContent aria-labelledby={`${appearanceId}-font-label`}>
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

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.ui_scale)}>
              <Label id={`${appearanceId}-ui-scale-label`} className="font-medium text-xs">
                {appearanceLabels.ui_scale}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-ui-scale-label`}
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

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.motion)}>
              <Label id={`${appearanceId}-motion-label`} className="font-medium text-xs">
                {appearanceLabels.motion}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-motion-label`}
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
            </div>

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.focus_outline)}>
              <Label id={`${appearanceId}-focus-outline-label`} className="font-medium text-xs">
                {appearanceLabels.focus_outline}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-focus-outline-label`}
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
            </div>

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.theme_mode)}>
              <Label id={`${appearanceId}-theme-mode-label`} className="font-medium text-xs">
                {appearanceLabels.theme_mode}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-theme-mode-label`}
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

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.content_layout)}>
              <Label id={`${appearanceId}-page-layout-label`} className="font-medium text-xs">
                {appearanceLabels.content_layout}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-page-layout-label`}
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
              </ToggleGroup>
            </div>

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.navbar_style)}>
              <Label id={`${appearanceId}-navbar-behavior-label`} className="font-medium text-xs">
                {appearanceLabels.navbar_style}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-navbar-behavior-label`}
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

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.sidebar_variant)}>
              <Label id={`${appearanceId}-sidebar-style-label`} className="font-medium text-xs">
                {appearanceLabels.sidebar_variant}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-sidebar-style-label`}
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

            <div className="space-y-1" hidden={!matchesFilter(appearanceLabels.sidebar_collapsible)}>
              <Label id={`${appearanceId}-sidebar-collapse-mode-label`} className="font-medium text-xs">
                {appearanceLabels.sidebar_collapsible}
              </Label>
              <ToggleGroup
                aria-labelledby={`${appearanceId}-sidebar-collapse-mode-label`}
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

            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" className="grow" onClick={exportSettings}>
                Export JSON
              </Button>
              <Button
                ref={importButton}
                type="button"
                size="sm"
                variant="outline"
                className="grow"
                onClick={() => importInput.current?.click()}
              >
                Import JSON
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
            </div>
            {importReview ? (
              <section aria-labelledby={`${appearanceId}-import-review`} className="space-y-2">
                <h5
                  ref={importReviewHeading}
                  id={`${appearanceId}-import-review`}
                  tabIndex={-1}
                  className="font-medium"
                >
                  Review appearance import
                </h5>
                <p className="wrap-anywhere text-muted-foreground text-xs">{importReview.name}</p>
                <AppearanceChangesPreview appearance={appearance} settings={importReview.settings} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={closeImportReview}>
                    Cancel
                  </Button>
                  <Button type="button" size="sm" onClick={applyFileImport}>
                    Apply settings
                  </Button>
                </div>
              </section>
            ) : (
              <PasteAppearanceJson appearance={appearance} onApply={applyImportedSettings} />
            )}
            <div>
              <Button
                ref={restoreDefaultsButton}
                type="button"
                size="sm"
                variant="outline"
                className="w-full text-xs"
                onClick={restoreDefaults}
              >
                Restore Defaults
              </Button>
              <div className={canUndoReset ? "mt-2 flex flex-wrap items-center justify-between gap-2" : "sr-only"}>
                <p role="status" className="text-muted-foreground text-xs">
                  {canUndoReset && "Appearance reset to defaults."}
                </p>
                {canUndoReset && (
                  <Button type="button" size="sm" variant="outline" onClick={undoReset}>
                    Undo reset
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
