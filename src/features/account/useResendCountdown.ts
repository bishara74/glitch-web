import { useEffect, useState } from "react";

const resendDelay = 200;

export function useResendCountdown() {
  const [until, setUntil] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [until]);
  return {
    seconds,
    start() {
      setUntil(Date.now() + resendDelay * 1000);
      setSeconds(resendDelay);
    },
  };
}
