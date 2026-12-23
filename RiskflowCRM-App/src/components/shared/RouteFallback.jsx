export default function RouteFallback() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      className="min-h-[60vh] w-full animate-pulse"
    >
      <div className="mb-3 h-8 w-56 rounded-lg bg-muted" />
      <div className="mb-8 h-4 w-80 max-w-full rounded bg-muted/70" />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-border/50 bg-muted/60" />
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-border/50 bg-muted/60" />
      <span className="sr-only">Loading page</span>
    </div>
  );
}
