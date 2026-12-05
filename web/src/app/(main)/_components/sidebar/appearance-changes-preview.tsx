import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { ImportedAppearanceSettings } from "@/lib/preferences/appearance-file";
import type { PreferenceKey, PreferenceValueMap } from "@/lib/preferences/preferences-config";

import { appearanceLabels, appearanceValueLabel } from "./appearance-labels";

const appearanceKeys = Object.keys(appearanceLabels) as PreferenceKey[];

export function useAppearanceReview(appearance: PreferenceValueMap, settings: ImportedAppearanceSettings | null) {
  const [excludedKeys, setExcludedKeys] = useState<PreferenceKey[]>([]);
  const changes = settings
    ? appearanceKeys.flatMap((key) => {
        const current = appearance[key];
        const next = settings[key];
        return next !== undefined && next !== current ? [{ key, current, next }] : [];
      })
    : [];
  const changedKeys = changes.map(({ key }) => key);
  const selectedKeys = changedKeys.filter((key) => !excludedKeys.includes(key));
  const canApply: boolean = changes.length === 0 || selectedKeys.length > 0;
  const setAllSelected = (selected: boolean) => {
    setExcludedKeys((keys) => {
      if (selected) return keys.filter((key) => !changedKeys.includes(key));
      return [...new Set([...keys, ...changedKeys])];
    });
  };
  return {
    changes,
    hasSettings: settings !== null,
    selectedKeys,
    canApply,
    resetSelection: () => setExcludedKeys([]),
    setSelected: (key: PreferenceKey, selected: boolean) =>
      setExcludedKeys((keys) => (selected ? keys.filter((existing) => existing !== key) : [...keys, key])),
    setAllSelected,
  };
}

export function AppearanceChangesPreview({ review }: { review: ReturnType<typeof useAppearanceReview> }) {
  const id = useId();
  const { changes, hasSettings, selectedKeys, canApply, setSelected, setAllSelected } = review;
  let status = "No appearance changes.";
  if (changes.length) status = canApply ? "Changes on apply" : "Select at least one change to apply.";
  let allChecked: boolean | "indeterminate" = false;
  if (selectedKeys.length > 0) allChecked = selectedKeys.length === changes.length ? true : "indeterminate";

  return (
    <div className={hasSettings ? "space-y-2 rounded-md border border-border p-2 text-xs" : "sr-only"}>
      <p role="status" className="font-medium">
        {hasSettings && status}
      </p>
      {changes.length > 0 && (
        <>
          <div className="flex items-center gap-2 border-border border-b pb-2">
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
          <dl id={`${id}-changes`} className="space-y-1">
            {changes.map(({ key, current, next }) => (
              <div key={key}>
                <dt className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${key}`}
                    checked={selectedKeys.includes(key)}
                    onCheckedChange={(checked) => setSelected(key, checked === true)}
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
    </div>
  );
}
