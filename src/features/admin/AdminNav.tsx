"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/ui/Button";
import { CutCard } from "@/ui/CutCard";
import { Sheet } from "@/ui/Sheet";

type Props = {
  active: "requests" | "stations" | "health";
  labels: { menu: string; close: string; requests: string; stations: string; health: string };
};

function Links({ active, labels, onNavigate }: Props & { onNavigate?: () => void }) {
  return (
    <nav aria-label={labels.menu} className="grid gap-1">
      {(["requests", "stations", "health"] as const).map((page) => (
        <Link
          key={page}
          href={`/admin/${page}`}
          onClick={onNavigate}
          aria-current={active === page ? "page" : undefined}
          className="edge flex min-h-12 items-center border-s-2 border-transparent px-3 py-2.5 text-start hover:bg-line-quiet aria-[current=page]:border-ink aria-[current=page]:bg-surface-raised"
        >
          {labels[page]}
        </Link>
      ))}
    </nav>
  );
}

export function AdminNav(props: Props) {
  const { labels } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="lg:hidden">
        <Button kind="secondary" onClick={() => setOpen(true)}>
          {labels.menu}
        </Button>
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          title={labels.menu}
          closeLabel={labels.close}
        >
          {open && <Links {...props} onNavigate={() => setOpen(false)} />}
        </Sheet>
      </div>
      <CutCard as="aside" className="hidden w-53 self-start lg:block lg:p-2">
        <Links {...props} />
      </CutCard>
    </>
  );
}
