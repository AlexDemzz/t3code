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

/** A board block: its project and time, then a title that may wrap, then what it is running. */
const BOARD_DEFAULT_STORED_LAYOUT: DefaultStoredLayout = {
  top: ["projectIcon", "projectName", "spacer", "time"],
  middle: ["title:wrap"],
  bottom: ["terminals", "subagents", "pullRequest", "issues", "spacer", "agents"],
  hidden: ["environment:wide", "branch:wide"],
};

/** The open thread's block also names its machine and branch. */
const BOARD_EXPANDED_STORED_LAYOUT: DefaultStoredLayout = {
  top: ["projectIcon", "projectName", "environment:compact", "spacer", "time"],
  middle: ["title:wrap"],
  bottom: ["branch:wide", "spacer", "terminals", "subagents", "pullRequest", "issues", "agents"],
  hidden: [],
};

// These shadow the star export above, so the sidebar, the layout editor and its reset agree.
export const resolveSidebarRowLayout = (stored: StoredSidebarRowLayout): SidebarRowLayout =>
  resolveLayoutFor(stored, BOARD_DEFAULT_STORED_LAYOUT);

/** The open thread's layout: the board's expanded block, unless the layout was arranged by hand. */
export const resolveExpandedSidebarRowLayout = (stored: StoredSidebarRowLayout): SidebarRowLayout =>
  resolveLayoutFor(stored, BOARD_EXPANDED_STORED_LAYOUT);

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveSidebarRowLayout({});

export const isDefaultSidebarRowLayout = (layout: SidebarRowLayout): boolean =>
  isDefaultLayoutFor(layout, BOARD_DEFAULT_STORED_LAYOUT);

export const storedSidebarRowLayout = (layout: SidebarRowLayout): StoredSidebarRowLayout =>
  storedLayoutFor(layout, BOARD_DEFAULT_STORED_LAYOUT);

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
