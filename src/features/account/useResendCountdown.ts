import { useEffect, useState } from "react";
import { elapsed, moment, type Moment } from "./elapsed";

export type CodeMethod = "email" | "whatsapp";

export function useResendCountdown(method: CodeMethod) {
  const resendDelay = (method === "email" ? 60 : 200) * 1000;
  const [sent, setSent] = useState(new Map<string, Moment>());
  const [now, setNow] = useState<Moment>({ wall: 0, monotonic: 0 });

  useEffect(() => {
    if (!sent.size) return;
    function tick() {
      const at = moment();
      setNow(at);
      if ([...sent.values()].some((since) => elapsed(since, at) >= resendDelay)) {
        setSent(
          (current) =>
            new Map([...current].filter(([, since]) => elapsed(since, at) < resendDelay)),
        );
      }
    }

    const timer = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [sent, resendDelay]);

  return {
    seconds(recipient: string, at = now) {
      const since = sent.get(recipient);
      return since ? Math.max(0, Math.ceil((resendDelay - elapsed(since, at)) / 1000)) : 0;
    },
    start(recipient: string) {
      const at = moment();
      setNow(at);
      setSent((current) => new Map(current).set(recipient, at));
    },
  };
}
