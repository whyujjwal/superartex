"use client";

import { Monitor, Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { persistPreference } from "@/lib/preferences/preferences-storage";
import { THEME_MODE_OPTIONS } from "@/lib/preferences/theme";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

export function ThemeSwitcher({ className }: { className?: string }) {
  const themeMode = usePreferencesStore((s) => s.themeMode);
  const setThemeMode = usePreferencesStore((s) => s.setThemeMode);
  const selectedLabel = THEME_MODE_OPTIONS.find(({ value }) => value === themeMode)?.label ?? themeMode;

  const changeTheme = (value: string) => {
    const option = THEME_MODE_OPTIONS.find((option) => option.value === value);
    if (!option || option.value === themeMode) return;
    setThemeMode(option.value);
    void persistPreference("theme_mode", option.value);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={cn("text-muted-foreground", className)}
          aria-label={`Theme, ${selectedLabel} selected`}
          title="Choose theme"
        >
          <Monitor aria-hidden="true" className="hidden [html[data-theme-mode=system]_&]:block" />
          <Moon aria-hidden="true" className="hidden dark:block [html[data-theme-mode=system]_&]:hidden" />
          <Sun aria-hidden="true" className="block dark:hidden [html[data-theme-mode=system]_&]:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={themeMode} onValueChange={changeTheme}>
          {THEME_MODE_OPTIONS.map(({ label, value }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
