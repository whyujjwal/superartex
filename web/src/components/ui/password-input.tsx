import { Eye, EyeOff } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const PASSWORD_REVEAL_SECONDS = 30;
const SECOND_MS = 1000;

type PasswordInputProps = Omit<ComponentProps<typeof Input>, "id" | "type"> & {
  id: string;
  passwordLabel?: string;
};

export function PasswordInput({
  className,
  disabled,
  id,
  passwordLabel = "password",
  "aria-describedby": describedBy,
  "aria-keyshortcuts": keyShortcuts,
  onKeyDown,
  onKeyUp,
  onBlur,
  ...props
}: PasswordInputProps) {
  const [revealSecondsLeft, setRevealSecondsLeft] = useState<number | null>(null);
  const visible = revealSecondsLeft !== null;
  const [capsLock, setCapsLock] = useState(false);
  const capsLockNoticeId = `${id}-caps-lock`;
  const description = capsLock ? [describedBy, capsLockNoticeId].filter(Boolean).join(" ") : describedBy;
  const shortcuts =
    visible && !keyShortcuts?.split(/\s+/).includes("Escape")
      ? [keyShortcuts, "Escape"].filter(Boolean).join(" ")
      : keyShortcuts;
  const [escapeHeld, setEscapeHeld] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);
  const pointerVisibility = useRef<boolean | null>(null);

  useEffect(() => {
    const input = visible ? fieldRef.current?.querySelector("input") : undefined;
    const form = input?.form;
    let clipboardTimer: ReturnType<typeof setTimeout> | undefined;

    function remask() {
      if (pointerVisibility.current !== null) pointerVisibility.current = false;
      setRevealSecondsLeft(null);
    }

    function resetReveal() {
      setCapsLock(false);
      setEscapeHeld(false);
      remask();
    }

    function hideOnBackground() {
      if (document.visibilityState === "hidden") resetReveal();
    }

    function commitRevealReset() {
      // Commit the masked input before the browser suspends or repaints this document.
      flushSync(resetReveal);
    }

    function hideOnPageRestore(event: PageTransitionEvent) {
      if (event.persisted) commitRevealReset();
    }

    function hideAfterClipboard(event: ClipboardEvent) {
      if (!input || input.selectionStart === input.selectionEnd) return;

      clearTimeout(clipboardTimer);
      // Keep the input readable until the browser has copied or cut the selected text.
      clipboardTimer = setTimeout(() => {
        if (!event.defaultPrevented) remask();
      }, 0);
    }

    function hideOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (!event.repeat && escapeHeld) setEscapeHeld(false);
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (!visible && !(escapeHeld && event.repeat)) return;
      const field = fieldRef.current;
      const focused = field?.ownerDocument.activeElement;
      if (!focused || event.target !== focused || !field?.contains(focused)) return;

      event.preventDefault();
      event.stopPropagation();
      if (visible) {
        setEscapeHeld(true);
        remask();
      }
    }

    function releaseEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setEscapeHeld(false);
    }

    document.addEventListener("visibilitychange", hideOnBackground);
    window.addEventListener("blur", resetReveal);
    window.addEventListener("pagehide", commitRevealReset);
    window.addEventListener("pageshow", hideOnPageRestore);
    window.addEventListener("beforeprint", remask);
    input?.addEventListener("copy", hideAfterClipboard);
    input?.addEventListener("cut", hideAfterClipboard);
    form?.addEventListener("submit", remask, { capture: true });
    // Capture before the document so an enclosing dialog cannot dismiss the focused field first.
    const trackEscape = visible || escapeHeld;
    if (trackEscape) {
      window.addEventListener("keydown", hideOnEscape, { capture: true });
      window.addEventListener("keyup", releaseEscape, { capture: true });
    }
    return () => {
      document.removeEventListener("visibilitychange", hideOnBackground);
      window.removeEventListener("blur", resetReveal);
      window.removeEventListener("pagehide", commitRevealReset);
      window.removeEventListener("pageshow", hideOnPageRestore);
      window.removeEventListener("beforeprint", remask);
      input?.removeEventListener("copy", hideAfterClipboard);
      input?.removeEventListener("cut", hideAfterClipboard);
      form?.removeEventListener("submit", remask, { capture: true });
      clearTimeout(clipboardTimer);
      if (trackEscape) {
        window.removeEventListener("keydown", hideOnEscape, { capture: true });
        window.removeEventListener("keyup", releaseEscape, { capture: true });
      }
    };
  }, [visible, escapeHeld]);

  useEffect(() => {
    if (!visible) return;
    const deadline = performance.now() + PASSWORD_REVEAL_SECONDS * SECOND_MS;

    function updateCountdown() {
      const remaining = deadline - performance.now();
      if (remaining <= 0) {
        setRevealSecondsLeft(null);
        return;
      }
      const seconds = Math.ceil(remaining / SECOND_MS);
      setRevealSecondsLeft((current) => (current === null ? null : seconds));
      timer = setTimeout(updateCountdown, Math.ceil(remaining - (seconds - 1) * SECOND_MS));
    }

    let timer = setTimeout(updateCountdown, SECOND_MS);
    return () => clearTimeout(timer);
  }, [visible]);

  return (
    <div className="print:hidden">
      <div
        ref={fieldRef}
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setEscapeHeld(false);
            setRevealSecondsLeft(null);
          }
        }}
      >
        <Input
          {...props}
          id={id}
          type={visible ? "text" : "password"}
          disabled={disabled}
          aria-describedby={description}
          aria-keyshortcuts={shortcuts}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className={cn("pr-9 [&::-ms-reveal]:hidden", className)}
          onKeyDown={(event) => {
            setCapsLock(event.getModifierState("CapsLock"));
            onKeyDown?.(event);
          }}
          onKeyUp={(event) => {
            setCapsLock(event.getModifierState("CapsLock"));
            onKeyUp?.(event);
          }}
          onBlur={(event) => {
            setCapsLock(false);
            onBlur?.(event);
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute inset-y-0 right-0.5 my-auto text-muted-foreground"
          aria-controls={id}
          aria-label={visible ? `Hide ${passwordLabel}` : `Show ${passwordLabel}`}
          aria-keyshortcuts={visible ? "Escape" : undefined}
          disabled={disabled}
          onPointerDown={(event) => {
            pointerVisibility.current = event.button === 0 && event.isPrimary ? !visible : null;
          }}
          onPointerCancel={() => {
            pointerVisibility.current = null;
          }}
          onMouseDown={(event) => {
            // Keep typing focus when a pointer activates the reveal button.
            if (event.button === 0) event.preventDefault();
          }}
          onClick={(event) => {
            // A blur between pointer press and click must not reverse a Hide action.
            const next = event.detail > 0 ? pointerVisibility.current : null;
            pointerVisibility.current = null;
            const button = event.currentTarget;
            if (!button.parentElement?.contains(button.ownerDocument.activeElement)) {
              button.focus({ preventScroll: true });
            }
            setRevealSecondsLeft((current) => {
              const reveal = next ?? (current === null);
              return reveal ? PASSWORD_REVEAL_SECONDS : null;
            });
          }}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
      <p id={capsLockNoticeId} role="status" className={cn("text-muted-foreground text-xs", capsLock && "mt-1")}>
        {capsLock ? "Caps Lock is on" : ""}
      </p>
      <p role="status" className="sr-only">
        {visible ? `The ${passwordLabel} is visible for up to ${PASSWORD_REVEAL_SECONDS} seconds.` : ""}
      </p>
      {revealSecondsLeft !== null && (
        <p aria-hidden="true" className="mt-1 text-muted-foreground text-xs tabular-nums">
          Hides in {revealSecondsLeft} {revealSecondsLeft === 1 ? "second" : "seconds"}.
        </p>
      )}
    </div>
  );
}
