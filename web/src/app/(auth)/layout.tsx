import type { ReactNode } from "react";

import { ThemeSwitcher } from "@/components/theme-switcher";
import { APP_CONFIG } from "@/config/app-config";

import styles from "./auth.module.css";
import { AuthConnectionStatus } from "./auth-connection-status";

export default function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <header className={styles.rail}>
        <span className={styles.mark} aria-hidden="true" />
        <span className={styles.wordmark}>{APP_CONFIG.name}</span>
        <ThemeSwitcher className="ms-auto text-sidebar-foreground" />
      </header>
      <main className={styles.main}>
        <div className={styles.content}>
          <AuthConnectionStatus />
          {children}
        </div>
      </main>
    </div>
  );
}
