import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListRowStatusInput,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

/** The board's sections, top to bottom. */
export const SIDEBAR_BOARD_BUCKETS = ["attention", "working", "done", "idle"] as const;
export type SidebarBoardBucket = (typeof SIDEBAR_BOARD_BUCKETS)[number];

const ATTENTION_STATUSES = new Set<ThreadListStatus>([
  "approval",
  "input",
  "action",
  "request",
  "failed",
  "limited",
]);
const WORKING_STATUSES = new Set<ThreadListStatus>(["preparing", "working", "waiting"]);

/** Which section a thread sits in: what it waits on, if anything, decides. */
export function sidebarBoardBucket(thread: ThreadListRowStatusInput): SidebarBoardBucket {
  const status = resolveThreadListRowStatus(thread);
  if (ATTENTION_STATUSES.has(status)) return "attention";
  if (WORKING_STATUSES.has(status)) return "working";
  if (status === "ready" && hasUnseenCompletion(thread)) return "done";
  return "idle";
}

/**
 * Orders threads by section and keeps each section's own order. A thread group moves as one, into
 * the most urgent section any of its members needs, so its rows stay under its heading.
 */
export function orderBySidebarBoardBucket<T>(
  threads: readonly T[],
  bucketOf: (thread: T) => SidebarBoardBucket,
  groupIdOf: (thread: T) => string | undefined,
): { readonly ordered: T[]; readonly bucketOf: Map<T, SidebarBoardBucket> } {
  const rank = (bucket: SidebarBoardBucket) => SIDEBAR_BOARD_BUCKETS.indexOf(bucket);
  const groupRank = new Map<string, number>();
  const groupStart = new Map<string, number>();
  threads.forEach((thread, index) => {
    const groupId = groupIdOf(thread);
    if (groupId === undefined) return;
    groupRank.set(groupId, Math.min(groupRank.get(groupId) ?? Infinity, rank(bucketOf(thread))));
    if (!groupStart.has(groupId)) groupStart.set(groupId, index);
  });
  // A group sorts at its first member's place, so nothing lands between its members.
  const ranked = threads.map((thread, index) => {
    const groupId = groupIdOf(thread);
    return groupId === undefined
      ? { thread, index, start: index, threadRank: rank(bucketOf(thread)) }
      : {
          thread,
          index,
          start: groupStart.get(groupId) ?? index,
          threadRank: groupRank.get(groupId) ?? 0,
        };
  });
  ranked.sort((a, b) => a.threadRank - b.threadRank || a.start - b.start || a.index - b.index);
  return {
    ordered: ranked.map((entry) => entry.thread),
    bucketOf: new Map(
      ranked.map((entry) => [entry.thread, SIDEBAR_BOARD_BUCKETS[entry.threadRank]!] as const),
    ),
  };
}
