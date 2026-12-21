import type { ReactNode } from "react";

import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

export const metadata: Metadata = {
  title: `Initial setup | ${APP_CONFIG.name}`,
};

export default function SetupLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
