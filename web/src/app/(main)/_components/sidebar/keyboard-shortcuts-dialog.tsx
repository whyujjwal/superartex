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
import { Switch } from "@/components/ui/switch";
import { setLocalStorageValue } from "@/lib/local-storage.client";
import {
  matchesShortcutHelpKey,
  OPEN_SHORTCUTS_HELP_KEY,
  REPORT_FIND_SHORTCUT_KEY,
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

const shortcuts = [
  { label: "Search pages", key: SEARCH_PAGES_KEY },
  { label: "Toggle sidebar", key: TOGGLE_SIDEBAR_KEY },
  { label: "Open keyboard shortcuts", key: OPEN_SHORTCUTS_HELP_KEY },
  {
    label: "Find in report",
    key: REPORT_FIND_SHORTCUT_KEY,
    description: "Focus the report preview in the Report tab first.",
  },
];

export function KeyboardShortcutsDialog({
  showPageSearch = true,
  showReportFind = false,
}: {
  showPageSearch?: boolean;
  showReportFind?: boolean;
}) {
  const switchId = useId();
  const singleKeySwitchId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const shortcutsEnabled = usePreferencesStore((state) => state.workspaceShortcutsEnabled);
  const setShortcutsEnabled = usePreferencesStore((state) => state.setWorkspaceShortcutsEnabled);
  const singleKeyShortcutsEnabled = usePreferencesStore((state) => state.singleKeyShortcutsEnabled);
  const setSingleKeyShortcutsEnabled = usePreferencesStore((state) => state.setSingleKeyShortcutsEnabled);
  const restoreShortcutDefaults = usePreferencesStore((state) => state.restoreShortcutDefaults);
  const [defaultsRestored, setDefaultsRestored] = useState(false);
  const singleKeyShortcutsActive = shortcutsEnabled && singleKeyShortcutsEnabled;
  const availableShortcuts = shortcuts.filter(({ key }) => {
    if (key === SEARCH_PAGES_KEY) return showPageSearch;
    if (key === OPEN_SHORTCUTS_HELP_KEY) return singleKeyShortcutsActive;
    if (key === REPORT_FIND_SHORTCUT_KEY) return showReportFind && singleKeyShortcutsActive;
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
              ? "Key combinations use Ctrl on Windows and Linux or Command on macOS."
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
          <dl className="divide-y divide-border">
            {availableShortcuts.map(({ label, key, description }) => (
              <div key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <dt className="font-medium">{label}</dt>
                <dd className="flex items-center gap-1.5">
                  {key === OPEN_SHORTCUTS_HELP_KEY || key === REPORT_FIND_SHORTCUT_KEY ? (
                    <Kbd>{key}</Kbd>
                  ) : (
                    <>
                      <Kbd>Ctrl + {key.toUpperCase()}</Kbd>
                      <span className="text-muted-foreground text-xs">or</span>
                      <Kbd>Command + {key.toUpperCase()}</Kbd>
                    </>
                  )}
                </dd>
                {description && <dd className="basis-full text-muted-foreground text-xs">{description}</dd>}
              </div>
            ))}
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
