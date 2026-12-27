import { useCallback, useEffect, useRef } from "react";

const tokenTimeout = 30_000;

// A null token means the check failed. An undefined token means the form was left.
type Token = string | null | undefined;
type Waiter = (token: Token) => void;

export function useCaptchaToken(active: boolean) {
  const token = useRef<string | undefined>(undefined);
  const failed = useRef(false);
  const waiting = useRef<Waiter | undefined>(undefined);

  const onToken = useCallback((value: string) => {
    token.current = value || undefined;
    failed.current = false;
    if (value) waiting.current?.(value);
  }, []);

  const onError = useCallback(() => {
    token.current = undefined;
    failed.current = true;
    waiting.current?.(null);
  }, []);

  useEffect(
    () => () => {
      token.current = undefined;
      failed.current = false;
      waiting.current?.(undefined);
    },
    [active],
  );

  function waitForToken(): Promise<Token> {
    if (token.current) return Promise.resolve(token.current);
    if (failed.current) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => waiting.current?.(null), tokenTimeout);
      waiting.current = (value) => {
        window.clearTimeout(timer);
        waiting.current = undefined;
        resolve(value);
      };
    });
  }

  function consume() {
    token.current = undefined;
    failed.current = false;
  }

  return { onToken, onError, waitForToken, consume };
}
