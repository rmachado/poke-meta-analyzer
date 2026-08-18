import { useState } from "react";
import type { SpriteInfo } from "../sprite";
import { spriteUrl } from "../sprite";

interface Props {
  info: SpriteInfo;
  size?: number;
  className?: string;
  title?: string;
}

export default function Sprite({ info, size = 24, className, title }: Props) {
  const [failed, setFailed] = useState(false);
  const url = failed ? undefined : spriteUrl(info);

  if (!url) {
    return <PokeFallback size={size} name={title} className={className} />;
  }
  return (
    <img
      src={url}
      width={size}
      height={size}
      alt={title ?? ""}
      title={title}
      loading="lazy"
      className={`object-contain ${className ?? ""}`}
      onError={() => setFailed(true)}
    />
  );
}

export function PokeFallback({ size, name, className }: { size: number; name?: string; className?: string }) {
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