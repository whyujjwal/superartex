"use client";

import { useEffect, useState } from "react";

import { auth, type CurrentUser } from "@/lib/auth";

const FALLBACK: CurrentUser = {
  id: "1",
  name: "SUPERARTEX",
  username: "superartex",
  email: "",
  avatar: "",
  role: "operator",
};

export function useCurrentUser(): CurrentUser {
  const [user, setUser] = useState<CurrentUser>(FALLBACK);

  useEffect(() => {
    function refresh() {
      try {
        const currentUser = auth.getCurrentUser() ?? FALLBACK;
        setUser(currentUser.name.trim() ? currentUser : { ...currentUser, name: FALLBACK.name });
      } catch {
        setUser(FALLBACK);
      }
    }

    const unsubscribe = auth.onCrossTabSessionChange(refresh);
    refresh();
    return unsubscribe;
  }, []);

  return user;
}
