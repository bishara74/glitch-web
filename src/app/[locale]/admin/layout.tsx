import type { ReactNode } from "react";
import { PageFrame } from "@/ui/PageFrame";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <PageFrame>{children}</PageFrame>;
}
