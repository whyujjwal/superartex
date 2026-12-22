"use client";

import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";

import { Keyboard, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { setLocalStorageValue } from "@/lib/local-storage.client";
import { copyText } from "@/lib/utils";
import {
  matchesShortcutHelpKey,
  OPEN_SHORTCUTS_HELP_KEY,
  REPORT_FIND_SHORTCUT_KEY,
  REPORT_NEXT_SECTION_KEY,
  REPORT_PREVIOUS_SECTION_KEY,
  REPORT_READ_MATCH_SHORTCUT,
  SEARCH_PAGES_KEY,
  SINGLE_KEY_SHORTCUTS_STORAGE_KEY,
  TOGGLE_SIDEBAR_KEY,
  WORKSPACE_SHORTCUTS_STORAGE_KEY,
} from "@/lib/workspace-shortcuts";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

const OPEN_KEYBOARD_LAYER_SELECTOR = [
  "dialog[open]",
  '[aria-modal="true"]:not([hidden]):not([data-state="closed"])',
  ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])[data-state="open"]',
].join(", ");

const REPORT_HIDE_SHORTCUT_KEY = "Escape";
const reportShortcutScope = "Focus the report preview in the Report tab first.";
const reportSectionShortcutScope = "For section shortcuts, focus the report preview or a report heading.";
const readMatchShortcutScope = "Focus Find in report with a matching search first.";
const sectionShortcutKeys: readonly string[] = [REPORT_PREVIOUS_SECTION_KEY, REPORT_NEXT_SECTION_KEY];
const singleKeyShortcutKeys = [OPEN_SHORTCUTS_HELP_KEY, REPORT_FIND_SHORTCUT_KEY, ...sectionShortcutKeys];
const reportShortcutKeys = [
  REPORT_FIND_SHORTCUT_KEY,
  ...sectionShortcutKeys,
  REPORT_HIDE_SHORTCUT_KEY,
  REPORT_READ_MATCH_SHORTCUT,
];
const SHORTCUT_REFERENCE_PLATFORM_KEY = "superartex-shortcut-reference-platform";
const SHORTCUT_REFERENCE_PLATFORM_CHANGED = "superartex:shortcut-reference-platform-changed";
const shortcutPlatforms = { all: "All platforms", macos: "macOS", pc: "Windows and Linux" } as const;
type ShortcutPlatform = keyof typeof shortcutPlatforms;
const shortcutKeyAliases: Readonly<Record<string, readonly string[]>> = {
  command: ["cmd", "⌘"],
  ctrl: ["control", "⌃"],
  option: ["opt", "⌥"],
  escape: ["esc"],
  enter: ["return", "↵", "⏎"],
  [OPEN_SHORTCUTS_HELP_KEY]: ["questionmark"],
  [REPORT_FIND_SHORTCUT_KEY]: ["slash", "forwardslash"],
  [REPORT_PREVIOUS_SECTION_KEY]: ["leftbracket", "openbracket", "leftsquarebracket"],
  [REPORT_NEXT_SECTION_KEY]: ["rightbracket", "closebracket", "rightsquarebracket"],
};

function isShortcutPlatform(value: unknown): value is ShortcutPlatform {
  return typeof value === "string" && Object.hasOwn(shortcutPlatforms, value);
}

const shortcuts = [
  { label: "Search pages", key: SEARCH_PAGES_KEY },
  { label: "Toggle sidebar", key: TOGGLE_SIDEBAR_KEY },
  { label: "Open keyboard shortcuts", key: OPEN_SHORTCUTS_HELP_KEY },
  {
    label: "Find in report",
    key: REPORT_FIND_SHORTCUT_KEY,
    requiresReportPreview: true,
  },
  { label: "Previous report section", key: REPORT_PREVIOUS_SECTION_KEY },
  { label: "Next report section", key: REPORT_NEXT_SECTION_KEY },
  { label: "Hide report preview", key: REPORT_HIDE_SHORTCUT_KEY, requiresReportPreview: true },
  { label: "Read current match", key: REPORT_READ_MATCH_SHORTCUT },
];

function shortcutKeys(key: string, platform: ShortcutPlatform): [string, string?] {
  if (key === REPORT_READ_MATCH_SHORTCUT) {
    if (platform === "macos") return ["Option + Enter"];
    if (platform === "pc") return ["Alt + Enter"];
    return ["Alt + Enter", "Option + Enter"];
  }
  if ([OPEN_SHORTCUTS_HELP_KEY, REPORT_FIND_SHORTCUT_KEY, REPORT_HIDE_SHORTCUT_KEY].includes(key)) return [key];
  if (sectionShortcutKeys.includes(key)) return [key];
  const letter = key.toUpperCase();
  if (platform === "macos") return [`Command + ${letter}`];
  if (platform === "pc") return [`Ctrl + ${letter}`];
  return [`Ctrl + ${letter}`, `Command + ${letter}`];
}

function shortcutChordVariants(label: string) {
  const keys = label.toLowerCase().split(" + ");
  return keys.reduce(
    (prefixes, key) =>
      prefixes.flatMap((prefix) => [key, ...(shortcutKeyAliases[key] ?? [])].map((name) => prefix + name)),
    [""],
  );
}

function matchesShortcutFilter(label: string, key: string, query: string, platform: ShortcutPlatform) {
  const action = label.toLowerCase();
  const words = query.split(" ");
  const matchesAction = (terms: string[]) => terms.every((term) => action.includes(term));
  if (matchesAction(words)) return true;

  const chords = shortcutKeys(key, platform).flatMap((name) => (name ? shortcutChordVariants(name) : []));
  const keyTerms = words.map((word) => word.replace(/\+/g, ""));
  const chordQuery = keyTerms.join("");
  if (chordQuery && chords.some((chord) => chord.includes(chordQuery))) return true;

  // A mixed query pairs a full chord at either end with words from the same action.
  const longestChord = Math.max(...chords.map((chord) => chord.length));
  let first = "";
  let last = "";
  for (let split = 1; split < words.length; split++) {
    const firstTerm = keyTerms[split - 1];
    const lastTerm = keyTerms[keyTerms.length - split];
    first += firstTerm;
    last = lastTerm + last;
    if (firstTerm && chords.includes(first) && matchesAction(words.slice(split))) return true;
    if (lastTerm && chords.includes(last) && matchesAction(words.slice(0, -split))) return true;
    if (first.length >= longestChord && last.length >= longestChord) break;
  }
  return false;
}

function ShortcutReferenceActions({
  items,
  platform,
  notes,
  filtered,
}: {
  items: typeof shortcuts;
  platform: ShortcutPlatform;
  notes: string[];
  filtered: boolean;
}) {
  const [message, setMessage] = useState("");
  const lines = items.map(({ label, key }) => `${label}: ${shortcutKeys(key, platform).join(" or ")}`);
  const text = [...lines, ...notes].join("\n");
  const description = filtered ? "matching shortcuts" : "available shortcuts";

  async function copyShortcuts(button: HTMLButtonElement) {
    setMessage("");
    const copied = await copyText(text, button).catch(() => false);
    const success = filtered ? "Matching shortcuts copied." : "Available shortcuts copied.";
    if (button.isConnected) setMessage(copied ? success : `Could not copy ${description}.`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={(event) => void copyShortcuts(event.currentTarget)}>
        {`Copy ${description}`}
      </Button>
      <Button asChild size="sm" variant="outline">
        <a
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}
          download="superartex-keyboard-shortcuts.txt"
        >
          {`Download ${description}`}
        </a>
      </Button>
      <p role="status" className="text-muted-foreground text-xs">
        {message}
      </p>
    </div>
  );
}

export function KeyboardShortcutsDialog({
  showPageSearch = true,
  showReportFind = false,
}: {
  showPageSearch?: boolean;
  showReportFind?: boolean;
}) {
  const switchId = useId();
  const singleKeySwitchId = useId();
  const platformId = useId();
  const filterId = useId();
  const shortcutListId = useId();
  const reportShortcutScopeId = useId();
  const reportSectionShortcutScopeId = useId();
  const readMatchShortcutScopeId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const workspaceSwitch = useRef<HTMLButtonElement>(null);
  const singleKeySwitch = useRef<HTMLButtonElement>(null);
  const attachDisabledShortcutGuide = useCallback((guide: HTMLDetailsElement | null) => {
    if (!guide) return;
    return () => {
      const document = guide.ownerDocument;
      if (!guide.contains(document.activeElement)) return;
      // Read the switches after React has applied the new shortcut settings.
      queueMicrotask(() => {
        if (document.activeElement !== document.body && !guide.contains(document.activeElement)) return;
        const target = singleKeySwitch.current?.disabled ? workspaceSwitch.current : singleKeySwitch.current;
        target?.focus({ preventScroll: true });
      });
    };
  }, []);
  const shortcutsEnabled = usePreferencesStore((state) => state.workspaceShortcutsEnabled);
  const setShortcutsEnabled = usePreferencesStore((state) => state.setWorkspaceShortcutsEnabled);
  const singleKeyShortcutsEnabled = usePreferencesStore((state) => state.singleKeyShortcutsEnabled);
  const setSingleKeyShortcutsEnabled = usePreferencesStore((state) => state.setSingleKeyShortcutsEnabled);
  const restoreShortcutDefaults = usePreferencesStore((state) => state.restoreShortcutDefaults);
  const [defaultsRestored, setDefaultsRestored] = useState(false);
  const [platform, setPlatform] = useState<ShortcutPlatform>("all");
  const [filter, setFilter] = useState("");
  const singleKeyShortcutsActive = shortcutsEnabled && singleKeyShortcutsEnabled;
  const contextShortcuts = shortcuts.filter(({ key }) => {
    if (key === SEARCH_PAGES_KEY) return showPageSearch;
    if (reportShortcutKeys.includes(key)) return showReportFind;
    return true;
  });
  const availableShortcuts = contextShortcuts.filter(
    ({ key }) => singleKeyShortcutsActive || !singleKeyShortcutKeys.includes(key),
  );
  const disabledSingleKeyShortcuts =
    shortcutsEnabled && !singleKeyShortcutsActive
      ? contextShortcuts.filter(({ key }) => singleKeyShortcutKeys.includes(key))
      : [];
  const filterTerm = filter.trim().toLowerCase().replace(/\s+/g, " ");
  const matchingShortcuts = filterTerm
    ? availableShortcuts.filter(({ label, key }) => matchesShortcutFilter(label, key, filterTerm, platform))
    : availableShortcuts;
  const shortcutNotes = [
    {
      id: reportShortcutScopeId,
      text: reportShortcutScope,
      included: matchingShortcuts.some(({ requiresReportPreview }) => requiresReportPreview),
    },
    {
      id: reportSectionShortcutScopeId,
      text: reportSectionShortcutScope,
      included: matchingShortcuts.some(({ key }) => sectionShortcutKeys.includes(key)),
    },
    {
      id: readMatchShortcutScopeId,
      text: readMatchShortcutScope,
      included: matchingShortcuts.some(({ key }) => key === REPORT_READ_MATCH_SHORTCUT),
    },
  ].filter(({ included }) => included);
  const matchCount = matchingShortcuts.length;
  const filterStatus =
    matchCount === 0
      ? "No matching shortcuts."
      : `${matchCount} matching ${matchCount === 1 ? "shortcut" : "shortcuts"}.`;

  useEffect(() => {
    function syncPlatform(expectedStorage?: Storage) {
      try {
        const storage = window.localStorage;
        if (expectedStorage && storage !== expectedStorage) return;
        const saved = storage.getItem(SHORTCUT_REFERENCE_PLATFORM_KEY);
        setPlatform(isShortcutPlatform(saved) ? saved : "all");
      } catch {
        // Keep the current platform when the browser blocks storage reads.
      }
    }

    function handleStorage({ key, storageArea }: StorageEvent) {
      if (storageArea && (key === null || key === SHORTCUT_REFERENCE_PLATFORM_KEY)) syncPlatform(storageArea);
    }

    function handlePlatformChange(event: Event) {
      const next = (event as CustomEvent<unknown>).detail;
      if (isShortcutPlatform(next)) setPlatform(next);
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) syncPlatform();
    }

    syncPlatform();
    window.addEventListener("storage", handleStorage);
    window.addEventListener(SHORTCUT_REFERENCE_PLATFORM_CHANGED, handlePlatformChange);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(SHORTCUT_REFERENCE_PLATFORM_CHANGED, handlePlatformChange);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  useEffect(() => {
    if (!singleKeyShortcutsActive) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const button = trigger.current;
      if (!button || !matchesShortcutHelpKey(event) || document.querySelector(OPEN_KEYBOARD_LAYER_SELECTOR)) return;
      event.preventDefault();
      button.click();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [singleKeyShortcutsActive]);

  useEffect(() => {
    if (!singleKeyShortcutsActive) setDefaultsRestored(false);
  }, [singleKeyShortcutsActive]);

  function changeShortcutsEnabled(enabled: boolean) {
    setShortcutsEnabled(enabled);
    setLocalStorageValue(WORKSPACE_SHORTCUTS_STORAGE_KEY, enabled ? "on" : "off");
  }

  function changeSingleKeyShortcutsEnabled(enabled: boolean) {
    if (!shortcutsEnabled) return;
    setSingleKeyShortcutsEnabled(enabled);
    setLocalStorageValue(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, enabled ? "on" : "off");
  }

  function changeReferencePlatform(next: string) {
    if (!isShortcutPlatform(next)) return;
    setPlatform(next);
    setLocalStorageValue(SHORTCUT_REFERENCE_PLATFORM_KEY, next);
    window.dispatchEvent(new CustomEvent(SHORTCUT_REFERENCE_PLATFORM_CHANGED, { detail: next }));
  }

  function resetShortcuts() {
    if (singleKeyShortcutsActive) return;
    restoreShortcutDefaults();
    setLocalStorageValue(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, "on");
    setLocalStorageValue(WORKSPACE_SHORTCUTS_STORAGE_KEY, "on");
    setDefaultsRestored(true);
  }

  function clearFilter() {
    setFilter("");
    filterInput.current?.focus();
  }

  function handleFilterShortcut(event: ReactKeyboardEvent<HTMLDivElement>) {
    const input = filterInput.current;
    if (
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
  }

  function handleFilterEscape(event: KeyboardEvent) {
    if (event.defaultPrevented || event.target !== filterInput.current) return;
    if (event.repeat || event.isComposing || event.keyCode === 229) {
      event.preventDefault();
      return;
    }
    if (!filter || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    clearFilter();
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          setDefaultsRestored(false);
          setFilter("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Keyboard shortcuts"
          aria-keyshortcuts={singleKeyShortcutsActive ? OPEN_SHORTCUTS_HELP_KEY : undefined}
          title="Keyboard shortcuts"
          className="shrink-0 text-muted-foreground"
        >
          <Keyboard aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent onEscapeKeyDown={handleFilterEscape} onKeyDown={handleFilterShortcut}>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            {shortcutsEnabled
              ? "Choose which shortcuts are available in this browser."
              : "Workspace shortcuts are off in this browser."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <Label htmlFor={switchId}>Enable workspace shortcuts</Label>
          <Switch
            ref={workspaceSwitch}
            id={switchId}
            checked={shortcutsEnabled}
            onCheckedChange={changeShortcutsEnabled}
          />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <Label htmlFor={singleKeySwitchId}>Enable single-key shortcuts</Label>
          <Switch
            ref={singleKeySwitch}
            id={singleKeySwitchId}
            checked={singleKeyShortcutsEnabled}
            disabled={!shortcutsEnabled}
            onCheckedChange={changeSingleKeyShortcutsEnabled}
          />
        </div>
        {disabledSingleKeyShortcuts.length > 0 && (
          <details ref={attachDisabledShortcutGuide} className="rounded-md border p-3">
            <summary className="cursor-pointer font-medium text-sm">Disabled single-key shortcuts</summary>
            <p className="mt-2 text-muted-foreground text-xs">Enable single-key shortcuts to use these keys.</p>
            <ul className="mt-2 space-y-1">
              {disabledSingleKeyShortcuts.map(({ label, key }) => (
                <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span>{label}</span>
                  <Kbd>{key}</Kbd>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-disabled={singleKeyShortcutsActive}
            className="aria-disabled:cursor-default aria-disabled:opacity-50"
            onClick={resetShortcuts}
          >
            Restore shortcut defaults
          </Button>
          <p role="status" className="sr-only">
            {defaultsRestored && singleKeyShortcutsActive && "Shortcut defaults restored."}
          </p>
        </div>
        {shortcutsEnabled && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor={platformId}>Show shortcuts for</Label>
              <NativeSelect
                id={platformId}
                size="sm"
                value={platform}
                onChange={(event) => changeReferencePlatform(event.currentTarget.value)}
              >
                {Object.entries(shortcutPlatforms).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="mt-3 space-y-1">
              <Label htmlFor={filterId}>Filter shortcuts</Label>
              <div className="relative">
                <Input
                  ref={filterInput}
                  id={filterId}
                  type="search"
                  autoComplete="off"
                  placeholder="Action, keys, or both"
                  aria-controls={shortcutListId}
                  aria-keyshortcuts={filter ? "Control+F Meta+F Escape" : "Control+F Meta+F"}
                  className="appearance-none pe-9 [&::-webkit-search-cancel-button]:hidden"
                  value={filter}
                  onChange={(event) => setFilter(event.currentTarget.value)}
                />
                {filter && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Clear shortcut filter"
                    title="Clear shortcut filter"
                    className="absolute inset-e-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                    onClick={clearFilter}
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </div>
              <p role="status" className="text-muted-foreground text-xs">
                {filterTerm && filterStatus}
              </p>
            </div>
            <dl id={shortcutListId} className="divide-y divide-border">
              {matchingShortcuts.map(({ label, key, requiresReportPreview }) => {
                const [primary, alternative] = shortcutKeys(key, platform);
                let scopeId = requiresReportPreview ? reportShortcutScopeId : undefined;
                if (sectionShortcutKeys.includes(key)) scopeId = reportSectionShortcutScopeId;
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                    <dt className="font-medium">{label}</dt>
                    <dd
                      aria-describedby={key === REPORT_READ_MATCH_SHORTCUT ? readMatchShortcutScopeId : scopeId}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <Kbd>{primary}</Kbd>
                      {alternative && (
                        <>
                          <span className="text-muted-foreground text-xs">or</span>
                          <Kbd>{alternative}</Kbd>
                        </>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {shortcutNotes.length > 0 && (
              <div className="space-y-1 text-muted-foreground text-xs">
                {shortcutNotes.map(({ id, text }) => (
                  <p key={id} id={id}>
                    {text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
        {shortcutsEnabled && matchCount > 0 && (
          <ShortcutReferenceActions
            key={`${platform}:${filterTerm}`}
            items={matchingShortcuts}
            platform={platform}
            notes={shortcutNotes.map(({ text }) => text)}
            filtered={Boolean(filterTerm)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
