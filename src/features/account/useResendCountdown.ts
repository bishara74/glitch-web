import { useEffect, useState } from "react";

export type CodeMethod = "email" | "whatsapp";

export function useResendCountdown(method: CodeMethod) {
  const resendDelay = method === "email" ? 60 : 200;
  const [deadlines, setDeadlines] = useState(new Map<string, number>());
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!deadlines.size) return;
    function tick() {
      const at = Date.now();
      setNow(at);
      if ([...deadlines.values()].some((until) => until <= at)) {
        setDeadlines((current) => new Map([...current].filter(([, until]) => until > at)));
      }
    }

    const timer = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadlines]);

  return {
    seconds(recipient: string, at = now) {
      return Math.max(0, Math.ceil(((deadlines.get(recipient) ?? 0) - at) / 1000));
    },
    start(recipient: string) {
      const at = Date.now();
      setNow(at);
      setDeadlines((current) => new Map(current).set(recipient, at + resendDelay * 1000));
    },
  };
}
