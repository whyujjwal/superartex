export const SEARCH_PAGES_KEY = "j";
export const TOGGLE_SIDEBAR_KEY = "b";
export const WORKSPACE_SHORTCUTS_STORAGE_KEY = "superartex-workspace-shortcuts";

const EDITABLE_SHORTCUT_FIELDS =
  'input, textarea, select, :is([role="textbox"], [role="searchbox"], [role="spinbutton"]):not([aria-readonly="true"])';

export function matchesWorkspaceShortcut(event: KeyboardEvent, key: string, editableException?: HTMLElement) {
  if (event.defaultPrevented || event.isComposing || event.key !== key || !(event.metaKey || event.ctrlKey)) {
    return false;
  }

  const target = event.composedPath()[0] ?? event.target;
  if (target === editableException || !(target instanceof Element)) return true;

  return !target.closest(EDITABLE_SHORTCUT_FIELDS) && !(target instanceof HTMLElement && target.isContentEditable);
}
