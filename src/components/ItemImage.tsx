import { useEffect, useState } from "react";
import { signedImageUrl } from "../lib/images";

export function ItemImage({ path, className = "thumb", alt = "" }: { path: string | null; className?: string; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (path) signedImageUrl(path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [path]);

  if (!path || !url) return <div className={`${className} thumb-placeholder`} aria-hidden="true">{path ? "…" : "No photo"}</div>;
  return <img src={url} className={className} alt={alt} loading="lazy" />;
}
