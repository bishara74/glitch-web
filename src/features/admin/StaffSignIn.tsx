"use client";

import { useState, useTransition } from "react";
import { signInWithGoogle } from "@/features/account/actions";
import { Button } from "@/ui/Button";
import { useOffline } from "@/ui/useOffline";

export function StaffSignIn({
  next,
  label,
  errorText,
  offlineText,
}: {
  next: string;
  label: string;
  errorText: string;
  offlineText: string;
}) {
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const offline = useOffline();
  return (
    <div className="grid gap-2">
      <Button
        busy={pending}
        unavailable={offline ? offlineText : undefined}
        onClick={() => {
          setError(false);
          startTransition(async () => {
            try {
              const result = await signInWithGoogle(next);
              if (result.ok) window.location.assign(result.data.url);
              else setError(true);
            } catch {
              setError(true);
            }
          });
        }}
      >
        {label}
      </Button>
      <p aria-live="polite" className="type-note text-danger">
        {error && errorText}
      </p>
    </div>
  );
}
