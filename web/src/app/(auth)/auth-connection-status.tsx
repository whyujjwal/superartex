import { BrowserOfflineStatus } from "@/components/browser-offline-status";

const noticeClassName = "mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-muted-foreground text-sm";

export function AuthConnectionStatus() {
  return (
    <BrowserOfflineStatus recovery={<p className={noticeClassName}>Your browser reports it is back online.</p>}>
      <p className={noticeClassName}>
        Your browser reports it is offline. Check your connection if sign-in or setup fails.
      </p>
    </BrowserOfflineStatus>
  );
}
