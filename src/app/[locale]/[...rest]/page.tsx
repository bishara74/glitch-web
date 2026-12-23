import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return { title: t("notFoundTitle") };
}

/** Every address without a page of its own, so the 404 has the reader's language. */
export default function UnknownPage() {
  notFound();
}
