import { useState } from 'react';

export function SetLogo({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="set-logo">
      {src && !failed ? (
        <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <div className="fallback">{name}</div>
      )}
    </div>
  );
}
