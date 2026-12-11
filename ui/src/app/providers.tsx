"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/i18n";
import { AuthProvider } from "@/auth/AuthContext";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <AuthProvider>{children}</AuthProvider>
    </I18nProvider>
  );
}
