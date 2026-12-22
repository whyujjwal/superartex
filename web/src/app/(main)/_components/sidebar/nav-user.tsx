"use client";

import { EllipsisVertical, KeyRound, LogOut, UserRound } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { useHideAccountDetails } from "@/hooks/use-hide-account-details";
import { getInitials } from "@/lib/utils";

import { ChangePasswordDialog, useChangePasswordDialog } from "./change-password-dialog";
import { SessionExpiryLabel } from "./session-expiry-label";
import { SignOutDialog, useSignOutDialog } from "./sign-out-dialog";

export function NavUser({
  user,
}: {
  readonly user: {
    readonly name: string;
    readonly email: string;
    readonly avatar: string;
  };
}) {
  const { isMobile } = useSidebar();
  const {
    hidden: hideAccountDetails,
    savedHidden,
    temporarilyHidden,
    saveFailed,
    savedPrivacyRef,
    retryControlRef,
    retrySaving,
    setSavedHidden,
    setHiddenUntilReload,
  } = useHideAccountDetails();
  const name = hideAccountDetails ? "Account" : user.name;
  const email = hideAccountDetails ? "" : user.email;
  const passwordDialog = useChangePasswordDialog();
  const signOutDialog = useSignOutDialog();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              ref={passwordDialog.triggerRef}
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              aria-label={hideAccountDetails ? "Sidebar account menu" : `Sidebar account menu for ${name}`}
              tooltip="Account settings"
            >
              <Avatar className="size-7 rounded-md group-data-[collapsible=icon]:size-4" aria-hidden="true">
                {!hideAccountDetails && <AvatarImage src={user.avatar || undefined} alt="" />}
                <AvatarFallback className="rounded-md bg-sidebar-accent text-sidebar-accent-foreground text-xs group-data-[collapsible=icon]:text-[9px]">
                  {hideAccountDetails ? <UserRound aria-hidden="true" className="size-3.5" /> : getInitials(name)}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left text-sm leading-tight" aria-hidden="true">
                <span className="truncate font-medium">{name}</span>
                {email && <span className="truncate text-sidebar-foreground text-xs">{email}</span>}
              </div>
              <EllipsisVertical className="ml-auto size-4" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
            onCloseAutoFocus={(event) => {
              passwordDialog.handleMenuCloseAutoFocus(event);
              signOutDialog.handleMenuCloseAutoFocus(event);
            }}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <Avatar className="h-8 w-8 rounded-lg">
                  {!hideAccountDetails && <AvatarImage src={user.avatar || undefined} alt={name} />}
                  <AvatarFallback className="rounded-lg">
                    {hideAccountDetails ? <UserRound aria-hidden="true" /> : getInitials(name)}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">{name}</span>
                  {email && <span className="truncate text-muted-foreground text-xs">{email}</span>}
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              ref={savedPrivacyRef}
              aria-description={
                saveFailed
                  ? "This change applies in this tab until reload."
                  : "Save this setting for future visits and other tabs."
              }
              checked={savedHidden}
              onCheckedChange={setSavedHidden}
              onSelect={(event) => event.preventDefault()}
            >
              Hide account details in menus
            </DropdownMenuCheckboxItem>
            {saveFailed && (
              <DropdownMenuItem ref={retryControlRef} onSelect={retrySaving}>
                Retry saving account privacy
              </DropdownMenuItem>
            )}
            <DropdownMenuCheckboxItem
              aria-description={
                savedHidden ? "Keeps this tab hidden if the saved preference is turned off." : "Applies only to this tab."
              }
              checked={temporarilyHidden}
              onCheckedChange={setHiddenUntilReload}
              onSelect={(event) => event.preventDefault()}
            >
              Hide account details until reload
            </DropdownMenuCheckboxItem>
            <SessionExpiryLabel />
            <DropdownMenuItem onSelect={passwordDialog.openFromMenu}>
              <KeyRound />
              Change password
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOutDialog.openFromMenu} className="text-destructive focus:text-destructive">
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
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
    </SidebarMenu>
  );
}
