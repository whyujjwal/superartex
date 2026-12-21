"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { ArrowRight } from "lucide-react";
import { flushSync } from "react-dom";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { api, InvalidSetupTokenError } from "@/lib/api";
import { auth } from "@/lib/auth";
import {
  generateNewPassword,
  getNewPasswordFeedback,
  NEW_PASSWORD_REQUIREMENTS,
  PASSWORD_GENERATED,
  PASSWORD_GENERATION_FAILED,
} from "@/lib/new-password";
import { cn } from "@/lib/utils";

import styles from "../auth.module.css";

type StatusCheck = "checking" | "retrying" | "unavailable" | "ready";
type SetupTokenError = { message: string; focusRevision: number | null };
const SETUP_TOKEN_ERROR_ID = "setup-token-error";

export default function SetupPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [generation, setGeneration] = useState(0);
  const [generationMessage, setGenerationMessage] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [setupTokenVersion, setSetupTokenVersion] = useState(0);
  const [setupTokenError, setSetupTokenError] = useState<SetupTokenError | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<StatusCheck>("checking");
  const setupTokenRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const setupTokenRevision = useRef(0);
  const focusRevision = useRef(0);
  const retrying = status === "retrying";
  const { isValid, lengthInvalid, confirmationMismatch, lengthMessage, lengthAnnouncement, confirmationMessage } =
    getNewPasswordFeedback(password, confirm);
  const trimmedSetupToken = setupToken.trim();
  const canSubmit = Boolean(trimmedSetupToken) && isValid;
  const canClearToken = !loading && Boolean(setupToken);
  const canClear = !loading && Boolean(setupToken || password || confirm);

  useEffect(() => {
    if (status !== "checking" && status !== "retrying") return;

    let active = true;
    api
      .authStatus()
      .then(({ initialized }) => {
        if (!active) return;
        if (initialized) {
          router.replace("/login");
          return;
        }
        setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("unavailable");
      });
    return () => {
      active = false;
    };
  }, [router, status]);

  useEffect(() => {
    if (status !== "unavailable") return;

    function retryStatusOnReconnect() {
      setStatus("retrying");
    }

    window.addEventListener("online", retryStatusOnReconnect);
    return () => window.removeEventListener("online", retryStatusOnReconnect);
  }, [status]);

  useEffect(() => {
    function trackFocus(event: FocusEvent) {
      // Disabling the submit button may move focus to the body while the request is pending.
      if (event.target !== document.body) focusRevision.current++;
    }

    document.addEventListener("focusin", trackFocus);
    return () => document.removeEventListener("focusin", trackFocus);
  }, []);

  useEffect(() => {
    if (setupTokenError?.focusRevision === focusRevision.current && document.hasFocus()) {
      setupTokenRef.current?.focus();
    }
  }, [setupTokenError]);

  function handleGenerate(event: React.MouseEvent<HTMLButtonElement>) {
    if (loading) return;
    const generated = generateNewPassword();
    if (generated === null) {
      setGenerationMessage(PASSWORD_GENERATION_FAILED);
      return;
    }

    event.currentTarget.focus({ preventScroll: true });
    setPassword(generated);
    setConfirm(generated);
    setGeneration((previous) => previous + 1);
    setGenerationMessage(PASSWORD_GENERATED);
    setError("");
  }

  function clearSetupFields(scope: "token" | "all") {
    if (scope === "token" ? !canClearToken : !canClear) return;

    setupTokenRevision.current++;
    // Remount the cleared fields masked before focusing the replacement token input.
    flushSync(() => {
      setSetupToken("");
      setSetupTokenError(null);
      setError("");
      setSetupTokenVersion((previous) => previous + 1);
      if (scope === "all") {
        setPassword("");
        setConfirm("");
        setGenerationMessage("");
        setGeneration((previous) => previous + 1);
      }
    });
    setupTokenRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || loading) return;
    setLoading(true);
    setError("");
    setSetupTokenError(null);
    const submittedTokenRevision = setupTokenRevision.current;
    const active = document.activeElement;
    const canRestoreFocus =
      active === document.body ||
      active === setupTokenRef.current ||
      active === passwordRef.current ||
      active === confirmRef.current ||
      active === submitButtonRef.current;
    const submittedFocusRevision = canRestoreFocus ? focusRevision.current : null;
    try {
      const { token } = await api.initPassword(password, trimmedSetupToken);
      auth.setToken(token);
      router.replace("/function/tasks");
    } catch (err) {
      if (err instanceof InvalidSetupTokenError) {
        if (setupTokenRevision.current === submittedTokenRevision) {
          setSetupTokenError({ message: err.message, focusRevision: submittedFocusRevision });
        }
      } else {
        setError(err instanceof Error ? err.message : "Initialization failed");
      }
    } finally {
      setLoading(false);
    }
  }

  if (status === "checking") {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        Checking setup state…
      </p>
    );
  }

  const unavailable = status !== "ready";
  return (
    <>
      <header className={styles.intro}>
        <h1 className={styles.title}>{unavailable ? "Setup status unavailable" : "Set initial password"}</h1>
        {!unavailable && (
          <p className="text-muted-foreground text-sm leading-relaxed">Use the setup token from the server log.</p>
        )}
      </header>
      {unavailable ? (
        <div className="flex flex-col gap-5">
          {retrying ? (
            <p role="status" className="text-muted-foreground text-sm">
              Checking setup state…
            </p>
          ) : (
            <p role="alert" className="text-muted-foreground text-sm">
              Unable to check initialization status. Retry to confirm whether setup is available.
            </p>
          )}
          <Button
            type="button"
            className="h-11 w-full aria-disabled:opacity-50"
            aria-disabled={retrying}
            onClick={() => {
              if (status === "unavailable") setStatus("retrying");
            }}
          >
            Retry status check
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="setup-token">Setup token</Label>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-controls="setup-token"
                onClick={() => clearSetupFields("token")}
                disabled={!canClearToken}
              >
                Clear setup token
              </Button>
            </div>
            <PasswordInput
              key={setupTokenVersion}
              id="setup-token"
              ref={setupTokenRef}
              passwordLabel="setup token"
              value={setupToken}
              onChange={(e) => {
                setupTokenRevision.current++;
                setSetupToken(e.target.value);
                setSetupTokenError(null);
              }}
              autoFocus={setupTokenVersion === 0}
              autoComplete="off"
              required
              aria-invalid={setupTokenError ? true : undefined}
              aria-describedby={setupTokenError ? SETUP_TOKEN_ERROR_ID : undefined}
              className="h-11 bg-card"
            />
            {setupTokenError && (
              <p id={SETUP_TOKEN_ERROR_ID} role="alert" className="text-destructive text-sm">
                {setupTokenError.message}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <PasswordInput
              key={generation}
              id="password"
              ref={passwordRef}
              passwordLabel="new password"
              value={password}
              onChange={(e) => {
                focusRevision.current++;
                setPassword(e.target.value);
                setGenerationMessage("");
              }}
              autoComplete="new-password"
              required
              aria-describedby="setup-password-requirements setup-password-feedback"
              aria-invalid={lengthInvalid || undefined}
              className="h-11 bg-card"
            />
            <p id="setup-password-requirements" className="text-muted-foreground text-xs">
              {NEW_PASSWORD_REQUIREMENTS}
            </p>
            <p
              id="setup-password-feedback"
              className={cn("text-xs", lengthInvalid ? "text-destructive" : "text-muted-foreground")}
            >
              {lengthMessage}
            </p>
            <p role="status" className="sr-only">
              {lengthAnnouncement}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleGenerate} disabled={loading}>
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
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <PasswordInput
              key={generation}
              id="confirm"
              ref={confirmRef}
              passwordLabel="password confirmation"
              value={confirm}
              onChange={(e) => {
                focusRevision.current++;
                setConfirm(e.target.value);
                setGenerationMessage("");
              }}
              autoComplete="new-password"
              required
              aria-describedby="setup-confirm-feedback"
              aria-invalid={confirmationMismatch || undefined}
              className="h-11 bg-card"
            />
            <p
              id="setup-confirm-feedback"
              role="status"
              className={cn("text-xs", confirmationMismatch ? "text-destructive" : "text-muted-foreground")}
            >
              {confirmationMessage}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <Button
            ref={submitButtonRef}
            type="submit"
            className="h-11 w-full justify-between px-4"
            disabled={loading || !canSubmit}
          >
            {loading ? "Saving..." : "Set password and sign in"}
            <ArrowRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => clearSetupFields("all")}
            disabled={!canClear}
          >
            Clear setup fields
          </Button>
        </form>
      )}
    </>
  );
}
