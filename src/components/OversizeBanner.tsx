/** Diagonal "OVERSIZE CARD" ribbon matching TCGplayer's jumbo product-photo watermark. */
export function OversizeBanner({ className }: { className?: string } = {}) {
  return (
    <div className={className ? `oversize-banner ${className}` : 'oversize-banner'} aria-hidden>
      <span className="oversize-banner-text">OVERSIZE CARD</span>
    </div>
  );
}
