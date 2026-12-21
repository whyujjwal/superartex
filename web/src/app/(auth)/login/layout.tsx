import type { ReactNode } from "react";

import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

export const metadata: Metadata = {
  title: `Sign in | ${APP_CONFIG.name}`,
};

export default function LoginLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
