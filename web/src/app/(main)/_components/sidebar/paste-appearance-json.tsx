import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  type ImportedAppearanceSettings,
  MAX_APPEARANCE_FILE_BYTES,
  parseAppearanceFile,
} from "@/lib/preferences/appearance-file";

export function PasteAppearanceJson({ onApply }: { onApply: (settings: ImportedAppearanceSettings) => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function close() {
    setError(null);
    setOpen(false);
    trigger.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.current?.value ?? "";
    if (text.length > MAX_APPEARANCE_FILE_BYTES || new TextEncoder().encode(text).length > MAX_APPEARANCE_FILE_BYTES) {
      setError("Appearance JSON must be 4 KB or smaller.");
      input.current?.focus();
      return;
    }

    const settings = parseAppearanceFile(text);
    if (!settings) {
      setError("Enter valid SUPERARTEX appearance JSON.");
      input.current?.focus();
      return;
    }

    onApply(settings);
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
        onClick={() => (open ? close() : setOpen(true))}
      >
        Paste JSON
      </Button>
      <div id={`${id}-paste`} hidden={!open}>
        {open && (
          <form className="space-y-2" onSubmit={submit}>
            <Label htmlFor={`${id}-json`}>Appearance JSON</Label>
            <Textarea
              ref={input}
              id={`${id}-json`}
              className="min-h-24 font-mono"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={() => setError(null)}
            />
            {error && (
              <p id={`${id}-error`} role="alert" className="text-destructive text-xs">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Apply settings
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
