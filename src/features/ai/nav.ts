import { useViewer } from "../viewer/store";
import { findText } from "./citations";

/** Jump to a cited page and highlight the quoted passage with the viewer's Find. */
export function showSource(page: number, snippet: string): void {
  const viewer = useViewer.getState();
  const query = findText(snippet);
  if (query) {
    viewer.setSearchOpen(true);
    viewer.patchSearch({ query });
  }
  viewer.goToPage(page - 1);
}
