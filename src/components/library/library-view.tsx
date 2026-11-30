"use client";

import AccessView from "@/components/library/access-view";
import FilesView from "@/components/library/files-view";
import LinksView from "@/components/library/links-view";
import { useLibraryTab } from "@/components/library/tabs";

export function LibraryView() {
  const tab = useLibraryTab();
  return tab === "fichiers" ? <FilesView /> : tab === "acces" ? <AccessView /> : <LinksView />;
}
