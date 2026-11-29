// Tiny inline icons (no icon library needed).
const s = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const SearchIcon = () => (
  <svg {...s}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
export const ChevronLeft = () => (
  <svg {...s}><path d="m15 18-6-6 6-6" /></svg>
);
export const ChevronRight = () => (
  <svg {...s}><path d="m9 18 6-6-6-6" /></svg>
);
export const RefreshIcon = () => (
  <svg {...s}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
);
export const ExternalIcon = () => (
  <svg {...s} width={13} height={13}><path d="M14 4h6v6" /><path d="M10 14 20 4" /><path d="M20 14v6H4V4h6" /></svg>
);
export const PlusIcon = () => (
  <svg {...s}><path d="M12 5v14M5 12h14" /></svg>
);
export const BackIcon = () => (
  <svg {...s}><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></svg>
);
