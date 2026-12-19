"use client";

import { type RefObject, useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { auth } from "@/lib/auth";

export function useSignOutDialog() {
  const [open, setOpen] = useState(false);
  const openingFromMenu = useRef(false);

  function openFromMenu() {
    openingFromMenu.current = true;
    setOpen(true);
  }

  function handleMenuCloseAutoFocus(event: Event) {
    if (!openingFromMenu.current) return;
    openingFromMenu.current = false;
    event.preventDefault();
  }

  return { open, setOpen, openFromMenu, handleMenuCloseAutoFocus };
}

export function SignOutDialog({
  open,
  onOpenChange,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const confirmed = useRef(false);

  function confirmSignOut() {
    if (confirmed.current) return;
    confirmed.current = true;
    auth.clearToken();
    // Start a fresh request with the cleared session cookie.
    window.location.href = "/login";
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onOpenAutoFocus={() => {
          confirmed.current = false;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = returnFocusRef.current;
          if (
            !confirmed.current &&
            trigger?.isConnected &&
            trigger.ownerDocument.activeElement === trigger.ownerDocument.body
          ) {
            trigger.focus({ preventScroll: true });
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out?</AlertDialogTitle>
          <AlertDialogDescription>Sign in again to continue using this workspace.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirmSignOut}>
            Sign out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
