export default function GlobalLoading() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded bg-white/[0.08]" />
          <div className="h-7 w-56 rounded-lg bg-white/[0.10]" />
        </div>
        <div className="h-9 w-36 rounded-lg bg-white/[0.10]" />
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <div className="exec-card h-64 p-5 space-y-4">
            <div className="h-5 w-48 rounded bg-white/[0.10]" />
            <div className="grid gap-3.5 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-40 rounded-xl border border-white/10 bg-white/[0.05]" />
              ))}
            </div>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div className="exec-card h-56 p-5" />
            <div className="exec-card h-56 p-5" />
          </div>
        </div>
        <div className="space-y-5 lg:col-span-4">
          <div className="grid gap-3 grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="exec-card h-24 p-4 flex flex-col justify-between">
                <div className="h-3 w-20 rounded bg-white/[0.08]" />
                <div className="h-6 w-14 rounded bg-white/[0.10]" />
              </div>
            ))}
          </div>
          <div className="h-36 rounded-2xl border border-[#E5B968]/25 bg-[#E5B968]/[0.06]" />
          <div className="exec-card h-52 p-5" />
        </div>
      </div>
    </div>
  );
}
