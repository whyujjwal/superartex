export const SEARCH_PAGES_KEY = "j";
export const TOGGLE_SIDEBAR_KEY = "b";
export const OPEN_SHORTCUTS_HELP_KEY = "?";
export const REPORT_FIND_SHORTCUT_KEY = "/";
export const REPORT_PREVIOUS_SECTION_KEY = "[";
export const REPORT_NEXT_SECTION_KEY = "]";
export const REPORT_READ_MATCH_SHORTCUT = "Alt+Enter";
export const WORKSPACE_SHORTCUTS_STORAGE_KEY = "superartex-workspace-shortcuts";
export const SINGLE_KEY_SHORTCUTS_STORAGE_KEY = "superartex-single-key-shortcuts";

const EDITABLE_SHORTCUT_FIELDS =
  'input, textarea, select, :is([role="textbox"], [role="searchbox"], [role="spinbutton"]):not([aria-readonly="true"])';

function canHandleWorkspaceShortcut(event: KeyboardEvent, editableException?: HTMLElement) {
  if (event.defaultPrevented || event.isComposing) return false;

  const target = event.composedPath()[0] ?? event.target;
  if (target === editableException || !(target instanceof Element)) return true;

  return !target.closest(EDITABLE_SHORTCUT_FIELDS) && !(target instanceof HTMLElement && target.isContentEditable);
}

export function matchesWorkspaceShortcut(event: KeyboardEvent, key: string, editableException?: HTMLElement) {
  return event.key === key && (event.metaKey || event.ctrlKey) && canHandleWorkspaceShortcut(event, editableException);
}

export function matchesShortcutHelpKey(event: KeyboardEvent) {
  return (
    event.key === OPEN_SHORTCUTS_HELP_KEY &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.repeat &&
    canHandleWorkspaceShortcut(event)
  );
}
