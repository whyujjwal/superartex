import type { ReactNode } from "react";

import { ThemeSwitcher } from "@/components/theme-switcher";
import { APP_CONFIG } from "@/config/app-config";

import styles from "./auth.module.css";
import { AuthConnectionStatus } from "./auth-connection-status";

export default function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className={styles.frame}>
      <a
        href="#account-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:font-medium focus:text-primary-foreground focus:text-sm focus:outline-2 focus:outline-ring focus:outline-offset-2 print:hidden"
      >
        Skip to account content
      </a>
      <header className={styles.rail}>
        <span className={styles.mark} aria-hidden="true" />
        <span className={styles.wordmark}>{APP_CONFIG.name}</span>
        <ThemeSwitcher className="ms-auto text-sidebar-foreground" />
      </header>
      <main id="account-content" tabIndex={-1} className={styles.main}>
        <div className={styles.content}>
          <AuthConnectionStatus />
          {children}
        </div>
      </main>
    </div>
  );
}
