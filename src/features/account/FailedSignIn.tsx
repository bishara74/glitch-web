"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { usePathname } from "@/i18n/navigation";

/** Only the sign-in control for this part of the site consumes the callback notice. */
export function FailedSignIn({
  staff = false,
  onFailed,
}: {
  staff?: boolean;
  onFailed: () => void;
}) {
  const path = usePathname();
  const failed = useSearchParams().getAll("sign_in").includes("failed");
  useEffect(() => {
    const admin = path === "/admin" || path.startsWith("/admin/");
    if (admin !== staff || !failed) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.getAll("sign_in").includes("failed")) return;
    url.searchParams.delete("sign_in", "failed");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    onFailed();
  }, [failed, onFailed, path, staff]);
  return null;
}
