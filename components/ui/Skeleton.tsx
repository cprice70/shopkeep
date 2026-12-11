/** Placeholder bars shown while content loads. Hidden from assistive technology. */
export function Skeleton({ width = "100%", lines = 1 }: { width?: number | string; lines?: number }) {
  return (
    <span aria-hidden="true" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {Array.from({ length: Math.max(1, lines) }, (_, index) => (
        <span key={index} className="sk-skeleton" style={{ width }} />
      ))}
    </span>
  );
}
