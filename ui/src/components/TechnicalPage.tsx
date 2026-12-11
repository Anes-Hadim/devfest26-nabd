"use client";

import type { ReactNode } from "react";
import { canUseTechnicalTools } from "@/api/roles";
import { useAuth } from "@/auth/AuthContext";
import { DEMO } from "@/demo";
import { useI18n } from "@/i18n";
import AppShell from "./AppShell";
import { Empty } from "./ui";

export default function TechnicalPage({ children, demoOnly }: { children: ReactNode; demoOnly?: boolean }) {
  const { user } = useAuth();
  const { t } = useI18n();

  if (canUseTechnicalTools(user?.role) && (!demoOnly || DEMO)) return children;

  return (
    <AppShell>
      <Empty>{t.common.forbidden}</Empty>
    </AppShell>
  );
}
