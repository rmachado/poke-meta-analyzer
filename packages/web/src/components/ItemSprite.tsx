import { useEffect, useState } from "react";
import { cn } from "../lib/utils";
import { itemSpriteUrl } from "../sprite";

interface ItemSpriteProps {
  name: string | undefined | null;
  size?: number;
  className?: string;
  title?: string;
}

export default function ItemSprite({
  name,
  size = 18,
  className,
  title,
}: ItemSpriteProps) {
  const url = itemSpriteUrl(name);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return null;
  }

  const label = title ?? name ?? "";

  return (
    <img
      src={url}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      title={label}
      loading="lazy"
      className={cn("inline-block shrink-0 object-contain", className)}
      onError={() => setFailed(true)}
    />
  );
}
