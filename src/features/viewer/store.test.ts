import { handleViewerKey } from "./shortcuts";
import { useViewer } from "./store";

const key = (
  k: string,
  mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }> = {},
) =>
  handleViewerKey({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: document.body,
    ...mods,
  });

describe("viewer store", () => {
  beforeEach(() => {
    useViewer.getState().reset(10);
    useViewer.setState({ zoom: 1, zoomMode: "custom" });
  });

  it("clamps page navigation and issues scroll requests", () => {
    const s = useViewer.getState();
    s.goToPage(99);
    expect(useViewer.getState().currentPage).toBe(9);
    const first = useViewer.getState().scrollRequest?.nonce ?? 0;
    s.goToPage(-5);
    expect(useViewer.getState().currentPage).toBe(0);
    expect(useViewer.getState().scrollRequest?.nonce).toBeGreaterThan(first);
  });

  it("clamps zoom to 50–400 % and steps through presets", () => {
    const s = useViewer.getState();
    s.setZoom(10);
    expect(useViewer.getState().zoom).toBe(4);
    s.setZoom(0.1);
    expect(useViewer.getState().zoom).toBe(0.5);
    s.setZoom(1);
    s.zoomStep(1);
    expect(useViewer.getState().zoom).toBe(1.1);
    expect(useViewer.getState().zoomMode).toBe("custom");
  });

  it("wraps through search hits", () => {
    const hit = (pageIndex: number) => ({ pageIndex, ordinal: 0, rects: [] });
    useViewer.getState().patchSearch({ hits: [hit(0), hit(1), hit(2)], active: 0 });
    useViewer.getState().stepHit(-1);
    expect(useViewer.getState().search.active).toBe(2);
    useViewer.getState().stepHit(1);
    expect(useViewer.getState().search.active).toBe(0);
  });

  it("rotates the view in quarter turns", () => {
    useViewer.getState().rotateView(-90);
    expect(useViewer.getState().viewRotation).toBe(270);
  });
});

describe("keyboard shortcuts", () => {
  beforeEach(() => useViewer.getState().reset(5));

  it("switches tools with V and H", () => {
    expect(key("h")).toBe(true);
    expect(useViewer.getState().tool).toBe("hand");
    key("V");
    expect(useViewer.getState().tool).toBe("select");
  });

  it("opens search with Ctrl+F and closes it with Escape", () => {
    key("f", { ctrlKey: true });
    expect(useViewer.getState().searchOpen).toBe(true);
    key("Escape");
    expect(useViewer.getState().searchOpen).toBe(false);
  });

  it("pages with PageDown/End and zooms with Ctrl+=", () => {
    key("PageDown");
    expect(useViewer.getState().currentPage).toBe(1);
    key("End");
    expect(useViewer.getState().currentPage).toBe(4);
    useViewer.setState({ zoom: 1 });
    key("=", { ctrlKey: true });
    expect(useViewer.getState().zoom).toBe(1.1);
  });

  it("ignores single-key shortcuts while typing", () => {
    const input = document.createElement("input");
    expect(
      handleViewerKey({
        key: "h",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        target: input,
      }),
    ).toBe(false);
  });
});
