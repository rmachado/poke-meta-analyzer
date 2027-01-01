import { useEffect, useState } from "react";
import type { SpriteInfo } from "../sprite";
import { spriteUrl } from "../sprite";

interface Props {
  info: SpriteInfo;
  size?: number;
  className?: string;
  title?: string;
}

export default function Sprite({ info, size = 24, className, title }: Props) {
  const rawUrl = spriteUrl(info);
  const [failed, setFailed] = useState(false);

  // Reset failed state whenever the resolved sprite URL changes so the
  // component recovers cleanly when reused for a different Pokémon.
  useEffect(() => {
    setFailed(false);
  }, [rawUrl]);

  const url = failed ? undefined : rawUrl;
  const alt = title ?? info.species ?? info.name ?? "";

  if (!url) {
    return <PokeFallback size={size} name={alt} className={className} />;
  }

  return (
    <img
      src={url}
      width={size}
      height={size}
      alt={alt}
      title={title ?? alt}
      loading="lazy"
      className={`object-contain ${className ?? ""}`}
      onError={() => setFailed(true)}
    />
  );
}

export function PokeFallback({
  size,
  name,
  className,
}: {
  size: number;
  name?: string;
  className?: string;
}) {
  return (
    <span
      title={name}
      style={{ width: size, height: size, fontSize: Math.max(9, size / 2.4) }}
      className={`inline-flex items-center justify-center rounded-full bg-slate-700/60 align-middle ${className ?? ""}`}
    >
      {(name ?? "?")[0]?.toUpperCase()}
    </span>
  );
}
