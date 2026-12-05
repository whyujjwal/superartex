import { BrowserOfflineStatus } from "@/components/browser-offline-status";

export function AuthConnectionStatus() {
  return (
    <BrowserOfflineStatus>
      <p className="mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-sm">
        Your browser reports it is offline. Check your connection if sign-in or setup fails.
      </p>
    </BrowserOfflineStatus>
  );
}
