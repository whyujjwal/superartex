import { Eye, EyeOff } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const PASSWORD_REVEAL_DURATION_MS = 30_000;

type PasswordInputProps = Omit<ComponentProps<typeof Input>, "id" | "type"> & {
  id: string;
  passwordLabel?: string;
};

export function PasswordInput({
  className,
  disabled,
  id,
  passwordLabel = "password",
  onKeyDown,
  onKeyUp,
  onBlur,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const pointerVisibility = useRef<boolean | null>(null);

  useEffect(() => {
    function remask() {
      if (pointerVisibility.current !== null) pointerVisibility.current = false;
      setVisible(false);
    }

    function hideOnBackground() {
      if (document.visibilityState === "hidden") remask();
    }

    document.addEventListener("visibilitychange", hideOnBackground);
    window.addEventListener("blur", remask);
    window.addEventListener("beforeprint", remask);
    return () => {
      document.removeEventListener("visibilitychange", hideOnBackground);
      window.removeEventListener("blur", remask);
      window.removeEventListener("beforeprint", remask);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;

    const expiry = setTimeout(() => setVisible(false), PASSWORD_REVEAL_DURATION_MS);
    return () => clearTimeout(expiry);
  }, [visible]);

  return (
    <div className="print:hidden">
      <div
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false);
        }}
      >
        <Input
          {...props}
          id={id}
          type={visible ? "text" : "password"}
          disabled={disabled}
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
            setVisible((value) => next ?? !value);
          }}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </div>
      <p role="status" className={cn("text-muted-foreground text-xs", capsLock && "mt-1")}>
        {capsLock ? "Caps Lock is on" : ""}
      </p>
      <p role="status" className={cn("text-muted-foreground text-xs", visible && "mt-1")}>
        {visible ? `The ${passwordLabel} is visible for up to ${PASSWORD_REVEAL_DURATION_MS / 1000} seconds.` : ""}
      </p>
    </div>
  );
}
