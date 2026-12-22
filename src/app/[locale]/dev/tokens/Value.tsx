/** A token name or value: always left-to-right English, even inside an Arabic line. */
export function Value({ children, strong = false }: { children: string; strong?: boolean }) {
  return (
    <bdi lang="en" dir="ltr" className={strong ? "type-ui text-ink" : "type-small text-ink-muted"}>
      {children}
    </bdi>
  );
}
