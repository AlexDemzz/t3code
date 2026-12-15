import {
  isDefaultSidebarRowLayout as isDefaultLayoutFor,
  resolveSidebarRowLayout as resolveLayoutFor,
  storedSidebarRowLayout as storedLayoutFor,
  type SidebarRowLayout,
  type SidebarRowToken,
  type StoredSidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";

export * from "@t3tools/client-runtime/thread-row-layout";

type DefaultStoredLayout = NonNullable<Parameters<typeof resolveLayoutFor>[1]>;

/**
 * The project rail names the project, so a card keeps only its title and its time or status.
 * Everything else starts hidden and stays one drag away in the layout editor.
 */
const RAIL_DEFAULT_STORED_LAYOUT: DefaultStoredLayout = {
  top: ["title", "time"],
  middle: [],
  bottom: [],
  hidden: [
    "projectIcon",
    "projectName",
    "environment:wide",
    "branch:wide",
    "terminals",
    "subagents",
    "pullRequest",
    "issues",
    "agents",
  ],
};

// These shadow the star export above, so the sidebar, the layout editor and its reset agree.
export const resolveSidebarRowLayout = (stored: StoredSidebarRowLayout): SidebarRowLayout =>
  resolveLayoutFor(stored, RAIL_DEFAULT_STORED_LAYOUT);

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveSidebarRowLayout({});

export const isDefaultSidebarRowLayout = (layout: SidebarRowLayout): boolean =>
  isDefaultLayoutFor(layout, RAIL_DEFAULT_STORED_LAYOUT);

export const storedSidebarRowLayout = (layout: SidebarRowLayout): StoredSidebarRowLayout =>
  storedLayoutFor(layout, RAIL_DEFAULT_STORED_LAYOUT);

const SHARED_TEXT_CLASS_NAME = "min-w-0 max-w-max basis-0 grow-[100]";

/**
 * Text items split a crowded line evenly and give back what they don't need, so a short branch
 * keeps its full width beside a long project name. Spacers get only what the text leaves over.
 */
export function sidebarRowItemFlexClassName(token: SidebarRowToken, titleStretches: boolean) {
  switch (token.id) {
    case "spacer":
      return "min-w-0 flex-1";
    case "title":
      // A crowded line still leaves the title a few characters.
      return titleStretches
        ? "min-w-12 basis-0 grow-[100]"
        : "min-w-12 max-w-max basis-0 grow-[100]";
    case "projectName":
      return SHARED_TEXT_CLASS_NAME;
    case "branch":
    case "environment":
      return token.form === "compact" ? "shrink-0" : SHARED_TEXT_CLASS_NAME;
    default:
      return "shrink-0";
  }
}
