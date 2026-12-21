"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Keyboard } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
const shortcutPlatforms = { all: "All platforms", macos: "macOS", pc: "Windows and Linux" } as const;
type ShortcutPlatform = keyof typeof shortcutPlatforms;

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

function readMatchShortcutHint(platform: ShortcutPlatform) {
  return platform === "all" ? `${readMatchShortcutScope} On macOS, use Option for Alt.` : readMatchShortcutScope;
}

function shortcutKeys(key: string, platform: ShortcutPlatform): [string, string?] {
  if (key === REPORT_READ_MATCH_SHORTCUT) return [platform === "macos" ? "Option + Enter" : "Alt + Enter"];
  if ([OPEN_SHORTCUTS_HELP_KEY, REPORT_FIND_SHORTCUT_KEY, REPORT_HIDE_SHORTCUT_KEY].includes(key)) return [key];
  if (sectionShortcutKeys.includes(key)) return [key];
  const letter = key.toUpperCase();
  if (platform === "macos") return [`Command + ${letter}`];
  if (platform === "pc") return [`Ctrl + ${letter}`];
  return [`Ctrl + ${letter}`, `Command + ${letter}`];
}

function ShortcutReferenceActions({ items, platform }: { items: typeof shortcuts; platform: ShortcutPlatform }) {
  const [message, setMessage] = useState("");
  const lines = items.map(({ label, key }) => `${label}: ${shortcutKeys(key, platform).join(" or ")}`);
  if (items.some(({ requiresReportPreview }) => requiresReportPreview)) lines.push(reportShortcutScope);
  if (items.some(({ key }) => sectionShortcutKeys.includes(key))) lines.push(reportSectionShortcutScope);
  if (items.some(({ key }) => key === REPORT_READ_MATCH_SHORTCUT)) lines.push(readMatchShortcutHint(platform));
  const text = lines.join("\n");

  async function copyShortcuts(button: HTMLButtonElement) {
    setMessage("");
    const copied = await copyText(text, button).catch(() => false);
    if (button.isConnected) setMessage(copied ? "Available shortcuts copied." : "Could not copy available shortcuts.");
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={(event) => void copyShortcuts(event.currentTarget)}>
        Copy available shortcuts
      </Button>
      <Button asChild size="sm" variant="outline">
        <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download="superartex-keyboard-shortcuts.txt">
          Download available shortcuts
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
  const reportShortcutScopeId = useId();
  const reportSectionShortcutScopeId = useId();
  const readMatchShortcutScopeId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const shortcutsEnabled = usePreferencesStore((state) => state.workspaceShortcutsEnabled);
  const setShortcutsEnabled = usePreferencesStore((state) => state.setWorkspaceShortcutsEnabled);
  const singleKeyShortcutsEnabled = usePreferencesStore((state) => state.singleKeyShortcutsEnabled);
  const setSingleKeyShortcutsEnabled = usePreferencesStore((state) => state.setSingleKeyShortcutsEnabled);
  const restoreShortcutDefaults = usePreferencesStore((state) => state.restoreShortcutDefaults);
  const [defaultsRestored, setDefaultsRestored] = useState(false);
  const [platform, setPlatform] = useState<ShortcutPlatform>("all");
  const singleKeyShortcutsActive = shortcutsEnabled && singleKeyShortcutsEnabled;
  const availableShortcuts = shortcuts.filter(({ key }) => {
    if (key === SEARCH_PAGES_KEY) return showPageSearch;
    if (key === OPEN_SHORTCUTS_HELP_KEY) return singleKeyShortcutsActive;
    if (key === REPORT_FIND_SHORTCUT_KEY || sectionShortcutKeys.includes(key)) {
      return showReportFind && singleKeyShortcutsActive;
    }
    if (key === REPORT_HIDE_SHORTCUT_KEY || key === REPORT_READ_MATCH_SHORTCUT) return showReportFind;
    return true;
  });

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

  function resetShortcuts() {
    if (singleKeyShortcutsActive) return;
    restoreShortcutDefaults();
    setLocalStorageValue(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, "on");
    setLocalStorageValue(WORKSPACE_SHORTCUTS_STORAGE_KEY, "on");
    setDefaultsRestored(true);
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) setDefaultsRestored(false);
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
      <DialogContent>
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
          <Switch id={switchId} checked={shortcutsEnabled} onCheckedChange={changeShortcutsEnabled} />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <Label htmlFor={singleKeySwitchId}>Enable single-key shortcuts</Label>
          <Switch
            id={singleKeySwitchId}
            checked={singleKeyShortcutsEnabled}
            disabled={!shortcutsEnabled}
            onCheckedChange={changeSingleKeyShortcutsEnabled}
          />
        </div>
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
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (Object.hasOwn(shortcutPlatforms, value)) setPlatform(value as ShortcutPlatform);
                }}
              >
                {Object.entries(shortcutPlatforms).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <dl className="divide-y divide-border">
              {availableShortcuts.map(({ label, key, requiresReportPreview }) => {
                const [primary, alternative] = shortcutKeys(key, platform);
                let scopeId = requiresReportPreview ? reportShortcutScopeId : undefined;
                if (sectionShortcutKeys.includes(key)) scopeId = reportSectionShortcutScopeId;
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                    <dt className="font-medium">{label}</dt>
                    <dd
                      aria-describedby={key === REPORT_READ_MATCH_SHORTCUT ? readMatchShortcutScopeId : scopeId}
                      className="flex items-center gap-1.5"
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
            {showReportFind && (
              <div className="space-y-1 text-muted-foreground text-xs">
                <p id={reportShortcutScopeId}>{reportShortcutScope}</p>
                {singleKeyShortcutsActive && <p id={reportSectionShortcutScopeId}>{reportSectionShortcutScope}</p>}
                <p id={readMatchShortcutScopeId}>{readMatchShortcutHint(platform)}</p>
              </div>
            )}
          </div>
        )}
        {shortcutsEnabled && <ShortcutReferenceActions key={platform} items={availableShortcuts} platform={platform} />}
      </DialogContent>
    </Dialog>
  );
}
