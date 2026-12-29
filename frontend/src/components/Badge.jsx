const CATEGORY_STYLES = {
  Academic: 'bg-sky-500/10 text-sky-400 border-sky-500/25',
  Technology: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/25',
  Finance: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  Personal: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  Research: 'bg-violet-500/10 text-violet-400 border-violet-500/25',
  Productivity: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/25',
  General: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25',
};

const STATUS_STYLES = {
  indexed: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  processing: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  uploaded: 'bg-sky-500/10 text-sky-400 border-sky-500/25',
  failed: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
};

export function CategoryBadge({ category }) {
  const cls = CATEGORY_STYLES[category] || CATEGORY_STYLES.General;
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${cls}`}>
      {category || 'General'}
    </span>
  );
}

export function StatusBadge({ status }) {
  const cls = STATUS_STYLES[status] || STATUS_STYLES.uploaded;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}

export function FileTypeBadge({ fileType }) {
  return (
    <span className="inline-flex items-center rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-medium uppercase text-zinc-700 dark:border-zinc-700/80 dark:bg-zinc-800/70 dark:text-zinc-300">
      {fileType}
    </span>
  );
}
