import type { ContentLayout, FocusOutline, MotionPreference, UiScale } from "./layout";

export function applyContentLayout(value: ContentLayout) {
  const root = document.documentElement;
  root.setAttribute("data-content-layout", value);
}

export function applyNavbarStyle(value: "sticky" | "scroll") {
  const root = document.documentElement;
  root.setAttribute("data-navbar-style", value);
}

export function applySidebarVariant(value: string) {
  const root = document.documentElement;
  root.setAttribute("data-sidebar-variant", value);
}

export function applySidebarCollapsible(value: string) {
  const root = document.documentElement;
  root.setAttribute("data-sidebar-collapsible", value);
}

export function applyFont(value: string) {
  const root = document.documentElement;
  root.setAttribute("data-font", value);
}

export function applyUiScale(value: UiScale) {
  document.documentElement.setAttribute("data-ui-scale", value);
}

export function applyMotion(value: MotionPreference) {
  document.documentElement.setAttribute("data-motion", value);
}

export function applyFocusOutline(value: FocusOutline) {
  document.documentElement.setAttribute("data-focus-outline", value);
}
