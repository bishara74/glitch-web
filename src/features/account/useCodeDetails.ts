import { useEffect, useState } from "react";

type Delivery = { recipient: string; challenge: string };

const empty = { recipient: "", delivery: null, code: "", expiresAt: 0 };
const retention = 600_000;

export function useCodeDetails(sheetOpen: boolean) {
  const [details, setDetails] = useState<{
    recipient: string;
    delivery: Delivery | null;
    code: string;
    expiresAt: number;
  }>(empty);

  useEffect(() => {
    if (!details.expiresAt) return;
    const deadline = sheetOpen || details.delivery ? details.expiresAt : 0;
    function expire() {
      if (Date.now() >= deadline) setDetails((current) => (current === details ? empty : current));
    }

    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [details, sheetOpen]);

  return {
    ...details,
    clear: () => setDetails(empty),
    typeRecipient(recipient: string) {
      setDetails({ ...empty, recipient, expiresAt: recipient ? Date.now() + retention : 0 });
    },
    delivered(recipient: string, delivery: Delivery) {
      setDetails({ recipient, delivery, code: "", expiresAt: Date.now() + retention });
    },
    changeRecipient() {
      setDetails((current) => ({ ...current, delivery: null, code: "" }));
    },
    typeCode(code: string) {
      setDetails((current) => ({ ...current, code }));
    },
  };
}
