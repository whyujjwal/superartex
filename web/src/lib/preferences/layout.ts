// Sidebar Variant
export const SIDEBAR_VARIANT_OPTIONS = [
  { label: "Sidebar", value: "sidebar" },
  { label: "Inset", value: "inset" },
  { label: "Floating", value: "floating" },
] as const;
export const SIDEBAR_VARIANT_VALUES = SIDEBAR_VARIANT_OPTIONS.map((v) => v.value);
export type SidebarVariant = (typeof SIDEBAR_VARIANT_VALUES)[number];

// Sidebar Collapsible
export const SIDEBAR_COLLAPSIBLE_OPTIONS = [
  { label: "Icon", value: "icon" },
  { label: "Offcanvas", value: "offcanvas" },
] as const;
export const SIDEBAR_COLLAPSIBLE_VALUES = SIDEBAR_COLLAPSIBLE_OPTIONS.map((v) => v.value);
export type SidebarCollapsible = (typeof SIDEBAR_COLLAPSIBLE_VALUES)[number];

// Content Layout
export const CONTENT_LAYOUT_OPTIONS = [
  { label: "Centered", value: "centered" },
  { label: "Full Width", value: "full-width" },
  { label: "Narrow", value: "narrow" },
] as const;
export const CONTENT_LAYOUT_VALUES = CONTENT_LAYOUT_OPTIONS.map((v) => v.value);
export type ContentLayout = (typeof CONTENT_LAYOUT_VALUES)[number];

// Navbar Style
export const NAVBAR_STYLE_OPTIONS = [
  { label: "Sticky", value: "sticky" },
  { label: "Scroll", value: "scroll" },
] as const;
export const NAVBAR_STYLE_VALUES = NAVBAR_STYLE_OPTIONS.map((v) => v.value);
export type NavbarStyle = (typeof NAVBAR_STYLE_VALUES)[number];

export const UI_SCALE_OPTIONS = [
  { label: "87.5%", value: "compact" },
  { label: "100%", value: "standard" },
  { label: "112.5%", value: "large" },
  { label: "125%", value: "extra-large" },
] as const;
export const UI_SCALE_VALUES = UI_SCALE_OPTIONS.map((option) => option.value);
export type UiScale = (typeof UI_SCALE_VALUES)[number];

export const MOTION_OPTIONS = [
  { label: "Follow system", value: "system" },
  { label: "Reduce", value: "reduce" },
] as const;
export const MOTION_VALUES = MOTION_OPTIONS.map((option) => option.value);
export type MotionPreference = (typeof MOTION_VALUES)[number];

export const FOCUS_OUTLINE_OPTIONS = [
  { label: "Standard", value: "standard" },
  { label: "Strong", value: "strong" },
  { label: "Follow system", value: "system" },
] as const;
export const FOCUS_OUTLINE_VALUES = FOCUS_OUTLINE_OPTIONS.map((option) => option.value);
export type FocusOutline = (typeof FOCUS_OUTLINE_VALUES)[number];
