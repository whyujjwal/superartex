import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  type ImportedAppearanceSettings,
  MAX_APPEARANCE_FILE_BYTES,
  parseAppearanceFile,
} from "@/lib/preferences/appearance-file";
import type { PreferenceKey, PreferenceValueMap } from "@/lib/preferences/preferences-config";

import { AppearanceChangesPreview, useAppearanceReview } from "./appearance-changes-preview";

export function PasteAppearanceJson({
  appearance,
  onOpen,
  onApply,
}: {
  appearance: PreferenceValueMap;
  onOpen: () => void;
  onApply: (settings: ImportedAppearanceSettings, keys: PreferenceKey[]) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [formatStatus, setFormatStatus] = useState("");
  const exceedsSizeLimit =
    draft.length > MAX_APPEARANCE_FILE_BYTES || new TextEncoder().encode(draft).byteLength > MAX_APPEARANCE_FILE_BYTES;
  const settings = draft && !exceedsSizeLimit ? parseAppearanceFile(draft) : null;
  const review = useAppearanceReview(appearance, settings);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function close() {
    setDraft("");
    setFormatStatus("");
    review.resetSelection();
    setError(null);
    setOpen(false);
    trigger.current?.focus();
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    onOpen();
    setOpen(true);
  }

  function formatDraft() {
    if (!settings) return;

    const formatted = JSON.stringify(JSON.parse(draft), null, 2);
    if (draft === formatted) {
      setFormatStatus("Appearance JSON is already formatted.");
      return;
    }
    setDraft(formatted);
    setFormatStatus("Appearance JSON formatted.");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) {
      setError(
        exceedsSizeLimit ? "Appearance JSON must be 4 KB or smaller." : "Enter valid SUPERARTEX appearance JSON.",
      );
      input.current?.focus();
      return;
    }

    if (!review.canApply) return;
    onApply(settings, review.selectedKeys);
    close();
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={open}
        aria-controls={`${id}-paste`}
        onClick={toggle}
      >
        Paste JSON
      </Button>
      <div id={`${id}-paste`} hidden={!open}>
        {open && (
          <form className="space-y-2" onSubmit={submit}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor={`${id}-json`}>Appearance JSON</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-controls={`${id}-json`}
                disabled={!settings}
                onClick={formatDraft}
              >
                Format JSON
              </Button>
            </div>
            <Textarea
              ref={input}
              id={`${id}-json`}
              className="min-h-24 font-mono"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setFormatStatus("");
                review.resetSelection();
                setError(null);
              }}
            />
            <p role="status" className={formatStatus ? "text-muted-foreground text-xs" : "sr-only"}>
              {formatStatus}
            </p>
            {error && (
              <p id={`${id}-error`} role="alert" className="text-destructive text-xs">
                {error}
              </p>
            )}
            <AppearanceChangesPreview review={review} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!review.canApply}>
                Apply settings
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
