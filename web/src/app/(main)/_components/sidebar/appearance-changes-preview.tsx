import { useId, useRef, useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { type ImportedAppearanceSettings, serializeAppearanceChangesFile } from "@/lib/preferences/appearance-file";
import type { PreferenceKey, PreferenceValueMap } from "@/lib/preferences/preferences-config";
import { copyText } from "@/lib/utils";

import { appearanceLabels, appearanceValueLabel } from "./appearance-labels";
import { downloadAppearanceJson } from "./download-appearance-json";

const appearanceKeys = Object.keys(appearanceLabels) as PreferenceKey[];

type ReviewSelection = {
  excludedKeys: PreferenceKey[];
  previousExcludedKeys: PreferenceKey[] | null;
};

export function useAppearanceReview(appearance: PreferenceValueMap, settings: ImportedAppearanceSettings | null) {
  const [{ excludedKeys, previousExcludedKeys }, setSelection] = useState<ReviewSelection>({
    excludedKeys: [],
    previousExcludedKeys: null,
  });
  const [selectedOnly, setSelectedOnly] = useState(false);
  const includedSettings = settings
    ? appearanceKeys.flatMap((key) => {
        const next = settings[key];
        return next !== undefined ? [{ key, current: appearance[key], next }] : [];
      })
    : [];
  const changes = includedSettings.filter(({ current, next }) => current !== next);
  const matchingSettings = includedSettings.filter(({ current, next }) => current === next);
  const changedKeys = changes.map(({ key }) => key);
  const selectedKeys = changedKeys.filter((key) => !excludedKeys.includes(key));
  const canApply: boolean = changes.length === 0 || selectedKeys.length > 0;
  const changeBulkSelection = (shouldExclude: (isExcluded: boolean) => boolean) => {
    setSelection((current) => {
      const next = [
        ...current.excludedKeys.filter((key) => !changedKeys.includes(key)),
        ...changedKeys.filter((key) => shouldExclude(current.excludedKeys.includes(key))),
      ];
      if (next.length === current.excludedKeys.length && next.every((key) => current.excludedKeys.includes(key))) {
        return current;
      }
      return { excludedKeys: next, previousExcludedKeys: current.excludedKeys };
    });
  };
  return {
    changes,
    matchingSettings,
    hasSettings: settings !== null,
    selectedKeys,
    canUndoBulkSelection: previousExcludedKeys !== null,
    selectedOnly,
    setSelectedOnly,
    canApply,
    serializeSelectedChanges: () => (settings ? serializeAppearanceChangesFile(settings, selectedKeys) : null),
    resetSelection: () => {
      setSelection({ excludedKeys: [], previousExcludedKeys: null });
      setSelectedOnly(false);
    },
    setSelected: (key: PreferenceKey, selected: boolean) =>
      setSelection((current) => {
        const wasSelected = !current.excludedKeys.includes(key);
        if (selected === wasSelected) return current;
        return {
          excludedKeys: selected
            ? current.excludedKeys.filter((existing) => existing !== key)
            : [...current.excludedKeys, key],
          previousExcludedKeys: null,
        };
      }),
    setAllSelected: (selected: boolean) => changeBulkSelection(() => !selected),
    invertSelection: () => changeBulkSelection((isExcluded) => !isExcluded),
    undoBulkSelection: () =>
      setSelection((current) =>
        current.previousExcludedKeys
          ? { excludedKeys: current.previousExcludedKeys, previousExcludedKeys: null }
          : current,
      ),
  };
}

export function AppearanceChangesPreview({ review }: { review: ReturnType<typeof useAppearanceReview> }) {
  const id = useId();
  const selectedOnlyControl = useRef<HTMLButtonElement>(null);
  const invertSelectionControl = useRef<HTMLButtonElement>(null);
  const {
    changes,
    matchingSettings,
    hasSettings,
    selectedKeys,
    canUndoBulkSelection,
    selectedOnly,
    setSelectedOnly,
    canApply,
    serializeSelectedChanges,
    setSelected,
    setAllSelected,
    invertSelection,
    undoBulkSelection,
  } = review;
  const selectionCount = `${selectedKeys.length} of ${changes.length} ${changes.length === 1 ? "change" : "changes"} selected`;
  const matchingCount = matchingSettings.length;
  const selectedChanges = changes.filter(({ key }) => selectedKeys.includes(key));
  const showSelectedOnly = selectedOnly && changes.length > 0;
  const visibleChanges = showSelectedOnly ? selectedChanges : changes;
  const selectedComparison = selectedChanges
    .map(
      ({ key, current, next }) =>
        `${appearanceLabels[key]}: ${appearanceValueLabel(key, current)} → ${appearanceValueLabel(key, next)}`,
    )
    .join("\n");
  const comparisonHref = selectedComparison
    ? `data:text/plain;charset=utf-8,${encodeURIComponent(selectedComparison)}`
    : undefined;
  let status = "No appearance changes.";
  if (changes.length) status = canApply ? "Changes on apply" : "Select at least one change to apply.";
  if (showSelectedOnly && selectedChanges.length === 0) {
    status = "No selected changes. Turn off the filter to show all changes.";
  }
  let allChecked: boolean | "indeterminate" = false;
  if (selectedKeys.length > 0) allChecked = selectedKeys.length === changes.length ? true : "indeterminate";

  async function copySelection(text: string | null, trigger: HTMLButtonElement, label: string) {
    if (!text) return;
    if (await copyText(text, trigger).catch(() => false)) {
      toast.success(`${label} copied.`);
    } else {
      toast.error(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  function downloadSelectedChanges() {
    const text = serializeSelectedChanges();
    if (text) downloadAppearanceJson(text, "superartex-appearance-selection.json");
  }

  return (
    <div className={hasSettings ? "space-y-2 rounded-md border border-border p-2 text-xs" : "sr-only"}>
      <div role="status">
        <p className="font-medium">{hasSettings && status}</p>
        {changes.length > 0 && <p className="text-muted-foreground">{selectionCount}</p>}
      </div>
      {changes.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b pb-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${id}-all`}
                checked={allChecked}
                onCheckedChange={(checked) => setAllSelected(checked === true)}
                aria-controls={`${id}-changes`}
              />
              <Label htmlFor={`${id}-all`} className="text-xs">
                Select all changes
              </Label>
            </div>
            <Button
              ref={invertSelectionControl}
              type="button"
              size="xs"
              variant="outline"
              aria-controls={`${id}-changes`}
              onClick={invertSelection}
            >
              Invert selection
            </Button>
            {canUndoBulkSelection && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-controls={`${id}-changes`}
                onClick={() => {
                  invertSelectionControl.current?.focus({ preventScroll: true });
                  undoBulkSelection();
                }}
              >
                Undo selection change
              </Button>
            )}
            <div className="flex items-center gap-2">
              <Checkbox
                ref={selectedOnlyControl}
                id={`${id}-selected-only`}
                checked={showSelectedOnly}
                onCheckedChange={(checked) => setSelectedOnly(checked === true)}
                aria-controls={`${id}-changes`}
              />
              <Label htmlFor={`${id}-selected-only`} className="text-xs">
                Show selected changes only
              </Label>
            </div>
          </div>
          <dl id={`${id}-changes`} className="space-y-1">
            {visibleChanges.map(({ key, current, next }) => (
              <div key={key}>
                <dt className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${key}`}
                    checked={selectedKeys.includes(key)}
                    onCheckedChange={(checked) => {
                      const selected = checked === true;
                      if (!selected && showSelectedOnly) selectedOnlyControl.current?.focus();
                      setSelected(key, selected);
                    }}
                    aria-describedby={`${id}-${key}-change`}
                  />
                  <Label htmlFor={`${id}-${key}`} className="text-xs">
                    {appearanceLabels[key]}
                  </Label>
                </dt>
                <dd id={`${id}-${key}-change`} className="ps-6 text-muted-foreground">
                  {appearanceValueLabel(key, current)}
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> to </span>
                  {appearanceValueLabel(key, next)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {matchingCount > 0 && !showSelectedOnly && (
        <details>
          <summary className="cursor-pointer font-medium">
            {matchingCount === 1
              ? "1 included setting already matches"
              : `${matchingCount} included settings already match`}
          </summary>
          <dl className="mt-1 space-y-1">
            {matchingSettings.map(({ key, next }) => (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt>{appearanceLabels[key]}</dt>
                <dd className="text-muted-foreground">{appearanceValueLabel(key, next)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {hasSettings && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-auto min-h-6 max-w-full whitespace-normal py-1"
            disabled={!selectedComparison}
            onClick={(event) =>
              void copySelection(selectedComparison, event.currentTarget, "Selected appearance comparison")
            }
          >
            Copy selected comparison as text
          </Button>
          <Button
            asChild
            size="xs"
            variant="outline"
            className="h-auto min-h-6 max-w-full whitespace-normal py-1 aria-disabled:opacity-50"
          >
            <a
              href={comparisonHref}
              role={selectedComparison ? undefined : "link"}
              aria-disabled={!selectedComparison || undefined}
              download="superartex-appearance-comparison.txt"
            >
              Download selected comparison as text
            </a>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-auto min-h-6 max-w-full whitespace-normal py-1"
            disabled={selectedKeys.length === 0}
            onClick={(event) =>
              void copySelection(serializeSelectedChanges(), event.currentTarget, "Selected appearance changes")
            }
          >
            Copy selected changes as JSON
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="h-auto min-h-6 max-w-full whitespace-normal py-1"
            disabled={selectedKeys.length === 0}
            onClick={downloadSelectedChanges}
          >
            Download selected changes as JSON
          </Button>
        </div>
      )}
    </div>
  );
}
