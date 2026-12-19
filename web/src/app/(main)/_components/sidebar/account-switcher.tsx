"use client";

import { useState } from "react";

import { Check, KeyRound, LogOut } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, getInitials } from "@/lib/utils";

import { ChangePasswordDialog, useChangePasswordDialog } from "./change-password-dialog";
import { SessionExpiryLabel } from "./session-expiry-label";
import { SignOutDialog, useSignOutDialog } from "./sign-out-dialog";

export function AccountSwitcher({
  users,
}: {
  readonly users: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly avatar: string;
    readonly role: string;
  }>;
}) {
  const [activeUserId, setActiveUserId] = useState(users[0]?.id);
  const activeUser = users.find((user) => user.id === activeUserId) ?? users[0];
  const passwordDialog = useChangePasswordDialog();
  const signOutDialog = useSignOutDialog();

  if (!activeUser) {
    return null;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={passwordDialog.triggerRef}
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Account menu"
            title={activeUser.name}
          >
            <Avatar className="size-8 rounded-lg" aria-hidden="true">
              <AvatarImage src={activeUser.avatar || undefined} alt="" />
              <AvatarFallback>{getInitials(activeUser.name)}</AvatarFallback>
            </Avatar>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="min-w-56 space-y-1 rounded-lg"
          side="bottom"
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(event) => {
            passwordDialog.handleMenuCloseAutoFocus(event);
            signOutDialog.handleMenuCloseAutoFocus(event);
          }}
        >
          {users.map((user) => (
            <DropdownMenuItem
              key={user.id}
              className={cn("p-0", user.id === activeUser.id && "bg-accent/50")}
              aria-current={user.id === activeUser.id ? "true" : undefined}
              onClick={() => setActiveUserId(user.id)}
            >
              <div className="flex w-full items-center gap-2 px-1 py-1.5">
                <Avatar className="size-9 rounded-lg">
                  <AvatarImage src={user.avatar || undefined} alt={user.name} />
                  <AvatarFallback>{getInitials(user.name)}</AvatarFallback>
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">{user.name}</span>
                  <span className="truncate text-xs capitalize">{user.role}</span>
                </div>
                <span
                  className={cn(
                    "mr-1 flex size-5 items-center justify-center rounded-full text-primary opacity-0",
                    user.id === activeUser.id && "opacity-100",
                  )}
                >
                  <Check aria-hidden="true" />
                </span>
              </div>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <SessionExpiryLabel />
          <DropdownMenuItem onSelect={passwordDialog.openFromMenu}>
            <KeyRound />
            Change password
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={signOutDialog.openFromMenu} className="text-destructive focus:text-destructive">
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog
        open={passwordDialog.open}
        onOpenChange={passwordDialog.setOpen}
        returnFocusRef={passwordDialog.triggerRef}
      />
      <SignOutDialog
        open={signOutDialog.open}
        onOpenChange={signOutDialog.setOpen}
        returnFocusRef={passwordDialog.triggerRef}
      />
    </>
  );
}
