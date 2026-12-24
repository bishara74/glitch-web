"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useTransition } from "react";
import { Button } from "@/ui/Button";

interface BookErrorProps {
  heading: ReactNode;
  message: string;
  retry: string;
}

/** The map could not be read. Trying again asks the server for the page once more. */
export function BookError({ heading, message, retry }: BookErrorProps) {
  const router = useRouter();
  const [isTrying, startTransition] = useTransition();
  return (
    <>
      {heading}
      <div className="grid justify-items-start gap-4 pt-6">
        <p role="alert" className="type-text text-danger">
          {message}
        </p>
        <Button busy={isTrying} onClick={() => startTransition(() => router.refresh())}>
          {retry}
        </Button>
      </div>
    </>
  );
}
