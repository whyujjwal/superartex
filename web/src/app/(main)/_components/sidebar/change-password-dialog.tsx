"use client";

import * as React from "react";

import { flushSync } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { api } from "@/lib/api";
import {
  generateNewPassword,
  getNewPasswordFeedback,
  NEW_PASSWORD_REQUIREMENTS,
  PASSWORD_GENERATED,
  PASSWORD_GENERATION_FAILED,
} from "@/lib/new-password";
import { cn } from "@/lib/utils";

const MATCHING_CURRENT_PASSWORD = "Choose a different password from the current one.";
const WRONG_CURRENT_PASSWORD = "Current password is wrong";
const SAFE_SERVER_ERRORS = new Set([
  WRONG_CURRENT_PASSWORD,
  "Data source temporarily unavailable, please retry later",
  "management console data source (PostgreSQL) is not connected",
  "Invalid request format",
  "New password cannot be empty",
  "Password must be at least 12 characters",
  "Password must not exceed 72 bytes",
  "Password not initialized; set a password first",
  "Password encryption failed",
  "Could not save the password. Please try again.",
]);

export function useChangePasswordDialog() {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const openingFromMenu = React.useRef(false);

  function openFromMenu() {
    openingFromMenu.current = true;
    setOpen(true);
  }

  function handleMenuCloseAutoFocus(event: Event) {
    if (!openingFromMenu.current) return;
    openingFromMenu.current = false;
    event.preventDefault();
  }

  return { open, setOpen, triggerRef, openFromMenu, handleMenuCloseAutoFocus };
}

export function ChangePasswordDialog({
  open,
  onOpenChange,
  returnFocusRef,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [oldPassword, setOldPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [currentPasswordVersion, setCurrentPasswordVersion] = React.useState(0);
  const [newPasswordVersion, setNewPasswordVersion] = React.useState(0);
  const [generationMessage, setGenerationMessage] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [submissionError, setSubmissionError] = React.useState("");
  const dialogVersion = React.useRef(0);
  const requestPending = React.useRef(false);
  const currentPasswordInput = React.useRef<HTMLInputElement>(null);
  const submitButton = React.useRef<HTMLButtonElement>(null);
  const { isValid, lengthInvalid, confirmationMismatch, lengthMessage, lengthAnnouncement, confirmationMessage } =
    getNewPasswordFeedback(newPassword, confirmPassword);
  const matchesCurrentPassword = Boolean(oldPassword) && oldPassword === newPassword;
  const newPasswordInvalid = lengthInvalid || matchesCurrentPassword;
  const canSubmit = Boolean(oldPassword) && isValid && !matchesCurrentPassword;
  const canClearCurrent = !saving && Boolean(oldPassword);
  const canClear = !saving && Boolean(oldPassword || newPassword || confirmPassword);
  const wrongPassword = submissionError === WRONG_CURRENT_PASSWORD;
  const submitLabel = submissionError ? "Retry change" : "Confirm change";

  React.useLayoutEffect(() => {
    if (!open) {
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setGenerationMessage("");
      setSubmissionError("");
    }
    return () => {
      dialogVersion.current++;
    };
  }, [open]);

  React.useEffect(() => {
    if (!open || saving || !submissionError) return;
    if (wrongPassword) currentPasswordInput.current?.focus();
    else submitButton.current?.focus();
  }, [open, saving, submissionError, wrongPassword]);

  function handleOpenChange(next: boolean) {
    if (!next) dialogVersion.current++;
    onOpenChange(next);
  }

  function handleGenerate(event: React.MouseEvent<HTMLButtonElement>) {
    if (saving) return;
    const generated = generateNewPassword();
    if (generated === null) {
      setGenerationMessage(PASSWORD_GENERATION_FAILED);
      return;
    }

    event.currentTarget.focus({ preventScroll: true });
    setNewPassword(generated);
    setConfirmPassword(generated);
    setNewPasswordVersion((previous) => previous + 1);
    setGenerationMessage(PASSWORD_GENERATED);
    if (!wrongPassword) setSubmissionError("");
  }

  function clearPasswords(scope: "current" | "all") {
    if (scope === "current" ? !canClearCurrent : !canClear) return;

    // Commit the cleared, masked inputs before focusing the replacement field.
    flushSync(() => {
      setOldPassword("");
      setSubmissionError("");
      setCurrentPasswordVersion((previous) => previous + 1);
      if (scope === "all") {
        setNewPassword("");
        setConfirmPassword("");
        setGenerationMessage("");
        setNewPasswordVersion((previous) => previous + 1);
      }
    });
    currentPasswordInput.current?.focus({ preventScroll: true });
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSubmit || requestPending.current) return;
    requestPending.current = true;
    const version = dialogVersion.current;
    const form = e.currentTarget;
    if (form.contains(form.ownerDocument.activeElement)) {
      submitButton.current?.focus();
    }
    setSaving(true);
    setSubmissionError("");
    try {
      await api.changePassword(oldPassword, newPassword);
      if (version !== dialogVersion.current) return;
      toast.success("Password changed");
      handleOpenChange(false);
    } catch (error) {
      if (version !== dialogVersion.current) return;
      const message = error instanceof Error ? error.message : "";
      if (message === "Unauthorized") return;
      setSubmissionError(
        SAFE_SERVER_ERRORS.has(message) ? message : "Unable to change the password. Please try again.",
      );
    } finally {
      requestPending.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          const input = currentPasswordInput.current;
          if (!input) return;
          input.focus({ preventScroll: true });
          if (input.ownerDocument.activeElement === input) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = returnFocusRef.current;
          // Radix restores focus after unmount. Leave a control focused in the meantime alone.
          if (trigger?.isConnected && trigger.ownerDocument.activeElement === trigger.ownerDocument.body) {
            trigger.focus({ preventScroll: true });
          }
        }}
      >
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>
              The username is fixed as <b>SUPERARTEX</b>. Enter the current password to verify; login tokens issued
              before the change stay valid until they expire.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="cp-old">Current password</Label>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-controls="cp-old"
                  onClick={() => clearPasswords("current")}
                  disabled={!canClearCurrent}
                >
                  Clear current password
                </Button>
              </div>
              <PasswordInput
                key={currentPasswordVersion}
                ref={currentPasswordInput}
                id="cp-old"
                passwordLabel="current password"
                autoComplete="current-password"
                required
                aria-describedby={wrongPassword ? "cp-current-error" : undefined}
                aria-invalid={wrongPassword || undefined}
                value={oldPassword}
                disabled={saving}
                onChange={(e) => {
                  setOldPassword(e.target.value);
                  setSubmissionError("");
                }}
              />
              {wrongPassword && (
                <p id="cp-current-error" role="alert" className="text-destructive text-xs">
                  {submissionError}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp-new">New password</Label>
              <PasswordInput
                key={newPasswordVersion}
                id="cp-new"
                passwordLabel="new password"
                autoComplete="new-password"
                required
                aria-describedby="cp-new-requirements cp-new-feedback"
                aria-invalid={newPasswordInvalid || undefined}
                value={newPassword}
                disabled={saving}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setGenerationMessage("");
                  if (!wrongPassword) setSubmissionError("");
                }}
              />
              <p id="cp-new-requirements" className="text-muted-foreground text-xs">
                {NEW_PASSWORD_REQUIREMENTS}
              </p>
              <p
                id="cp-new-feedback"
                className={cn("text-xs", newPasswordInvalid ? "text-destructive" : "text-muted-foreground")}
              >
                {matchesCurrentPassword ? MATCHING_CURRENT_PASSWORD : lengthMessage}
              </p>
              <p role="status" className="sr-only">
                {matchesCurrentPassword ? MATCHING_CURRENT_PASSWORD : lengthAnnouncement}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={handleGenerate} disabled={saving}>
                  Generate password
                </Button>
                <p
                  role="status"
                  className={cn(
                    "text-xs",
                    generationMessage === PASSWORD_GENERATION_FAILED ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {generationMessage}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="cp-confirm">Confirm new password</Label>
              <PasswordInput
                key={newPasswordVersion}
                id="cp-confirm"
                passwordLabel="new password confirmation"
                autoComplete="new-password"
                required
                aria-describedby="cp-confirm-feedback"
                aria-invalid={confirmationMismatch || undefined}
                value={confirmPassword}
                disabled={saving}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setGenerationMessage("");
                  if (!wrongPassword) setSubmissionError("");
                }}
              />
              <p
                id="cp-confirm-feedback"
                role="status"
                className={cn("text-xs", confirmationMismatch ? "text-destructive" : "text-muted-foreground")}
              >
                {confirmationMessage}
              </p>
            </div>
          </div>
          {submissionError && !wrongPassword && (
            <p role="alert" className="mb-4 text-destructive text-sm">
              {submissionError}
            </p>
          )}
          <p role="status" className="sr-only">
            {saving ? "Changing password. Please wait." : ""}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => clearPasswords("all")}
              disabled={!canClear}
            >
              Clear password fields
            </Button>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              ref={submitButton}
              type="submit"
              disabled={!canSubmit}
              aria-disabled={saving || undefined}
              className="aria-disabled:cursor-wait aria-disabled:opacity-50"
            >
              {saving ? "Changing…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
