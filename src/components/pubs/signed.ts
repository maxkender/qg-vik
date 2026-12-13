"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Des URL signées (1 h) pour des fichiers privés du stockage « creas ». */
export function useSigned(paths: (string | null | undefined)[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = [...new Set(paths.filter((p): p is string => Boolean(p)))].join("|");
  useEffect(() => {
    const missing = key ? key.split("|").filter((p) => !(p in urls)).slice(0, 100) : [];
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().storage.from("creas").createSignedUrls(missing, 3600).then(({ data }) => {
      if (alive) setUrls((u) => ({ ...u, ...Object.fromEntries(missing.map((p, i) => [p, data?.[i]?.signedUrl ?? ""])) }));
    });
    return () => { alive = false; };
  }, [key, urls]);
  return urls;
}
