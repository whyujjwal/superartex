import type { ImportedAppearanceSettings } from "@/lib/preferences/appearance-file";
import type { PreferenceKey, PreferenceValueMap } from "@/lib/preferences/preferences-config";

import { appearanceLabels, appearanceValueLabel } from "./appearance-labels";

const appearanceKeys = Object.keys(appearanceLabels) as PreferenceKey[];

export function AppearanceChangesPreview({
  appearance,
  settings,
}: {
  appearance: PreferenceValueMap;
  settings: ImportedAppearanceSettings | null;
}) {
  const changes = settings
    ? appearanceKeys.flatMap((key) => {
        const current = appearance[key];
        const next = settings[key];
        return next !== undefined && next !== current ? [{ key, current, next }] : [];
      })
    : [];

  return (
    <div className={settings ? "space-y-2 rounded-md border border-border p-2 text-xs" : "sr-only"}>
      <p role="status" className="font-medium">
        {settings && (changes.length ? "Changes on apply" : "No appearance changes.")}
      </p>
      {changes.length > 0 && (
        <dl className="space-y-1">
          {changes.map(({ key, current, next }) => (
            <div key={key}>
              <dt>{appearanceLabels[key]}</dt>
              <dd className="text-muted-foreground">
                {appearanceValueLabel(key, current)}
                <span aria-hidden="true"> → </span>
                <span className="sr-only"> to </span>
                {appearanceValueLabel(key, next)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
