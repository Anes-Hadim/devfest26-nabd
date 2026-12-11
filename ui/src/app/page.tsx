"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeFor } from "@/api/roles";
import { useAuth } from "@/auth/AuthContext";

export default function Index() {
  const { user, ready } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready) router.replace(user ? homeFor(user.role) : "/login");
  }, [ready, user, router]);
  return null;
}
