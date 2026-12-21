import { fontOptions } from "@/lib/fonts/registry";
import {
  CONTENT_LAYOUT_OPTIONS,
  FOCUS_OUTLINE_OPTIONS,
  MOTION_OPTIONS,
  NAVBAR_STYLE_OPTIONS,
  SIDEBAR_COLLAPSIBLE_OPTIONS,
  SIDEBAR_VARIANT_OPTIONS,
  UI_SCALE_OPTIONS,
} from "@/lib/preferences/layout";
import { PREFERENCE_DEFAULTS, type PreferenceKey, type PreferenceValueMap } from "@/lib/preferences/preferences-config";
import { THEME_MODE_OPTIONS, THEME_PRESET_OPTIONS } from "@/lib/preferences/theme";

export const appearanceLabels = {
  theme_preset: "Theme Preset",
  font: "Fonts",
  ui_scale: "UI Scale",
  motion: "Motion",
  focus_outline: "Focus outline",
  theme_mode: "Theme Mode",
  content_layout: "Page Layout",
  navbar_style: "Navbar Behavior",
  sidebar_variant: "Sidebar Style",
  sidebar_collapsible: "Sidebar Collapse Mode",
} satisfies Record<PreferenceKey, string>;

const appearanceOptions: Record<PreferenceKey, readonly { value: string; label: string }[]> = {
  theme_preset: THEME_PRESET_OPTIONS,
  font: fontOptions.map(({ key, label }) => ({ value: key, label })),
  ui_scale: UI_SCALE_OPTIONS,
  motion: MOTION_OPTIONS,
  focus_outline: FOCUS_OUTLINE_OPTIONS,
  theme_mode: THEME_MODE_OPTIONS,
  content_layout: CONTENT_LAYOUT_OPTIONS,
  navbar_style: NAVBAR_STYLE_OPTIONS,
  sidebar_variant: SIDEBAR_VARIANT_OPTIONS,
  sidebar_collapsible: SIDEBAR_COLLAPSIBLE_OPTIONS,
};

function findAppearanceValueLabel(key: PreferenceKey, value: string) {
  return appearanceOptions[key].find((option) => option.value === value)?.label;
}

export function appearanceValueLabel(key: PreferenceKey, value: string) {
  return findAppearanceValueLabel(key, value) ?? value;
}

export function formatChangedAppearanceSettings(appearance: PreferenceValueMap) {
  const keys = Object.keys(appearanceLabels) as PreferenceKey[];
  return keys
    .flatMap((key) => {
      const value = appearance[key];
      if (value === PREFERENCE_DEFAULTS[key]) return [];
      const label = findAppearanceValueLabel(key, value);
      return label ? [`${appearanceLabels[key]}: ${label}`] : [];
    })
    .join("\n");
}

export function normalizeAppearanceFilter(text: string) {
  return text
    .toLowerCase()
    .replace(/[-\s]+/g, " ")
    .trim();
}

export function matchesAppearanceFilter(key: PreferenceKey, normalizedFilter: string, currentOption?: string) {
  const settingLabel = normalizeAppearanceFilter(appearanceLabels[key]);
  const optionTerms = normalizedFilter.split(" ").filter((term) => !settingLabel.includes(term));
  if (optionTerms.length === 0) return true;

  return appearanceOptions[key].some(({ value, label }) => {
    if (currentOption !== undefined && currentOption !== value) return false;
    const optionLabel = normalizeAppearanceFilter(label);
    return optionTerms.every((term) => optionLabel.includes(term));
  });
}
