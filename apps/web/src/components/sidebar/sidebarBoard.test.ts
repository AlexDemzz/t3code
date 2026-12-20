import { describe, expect, it } from "vite-plus/test";

import {
  orderBySidebarBoardBucket,
  sidebarBoardBucket,
  type SidebarBoardBucket,
} from "./sidebarBoard";

interface Row {
  readonly name: string;
  readonly bucket: SidebarBoardBucket;
  readonly group?: string;
}

const order = (rows: readonly Row[]) => {
  const { ordered, bucketOf } = orderBySidebarBoardBucket(
    rows,
    (row) => row.bucket,
    (row) => row.group,
  );
  return ordered.map((row) => `${row.name}:${bucketOf.get(row)}`);
};

describe("orderBySidebarBoardBucket", () => {
  it("lists sections from what needs you to what is idle, keeping each section's order", () => {
    expect(
      order([
        { name: "a", bucket: "idle" },
        { name: "b", bucket: "done" },
        { name: "c", bucket: "attention" },
        { name: "d", bucket: "done" },
        { name: "e", bucket: "working" },
      ]),
    ).toEqual(["c:attention", "e:working", "b:done", "d:done", "a:idle"]);
  });

  it("moves a thread group as one, into the most urgent section a member needs", () => {
    expect(
      order([
        { name: "a", bucket: "done" },
        { name: "g1", bucket: "idle", group: "g" },
        { name: "b", bucket: "working" },
        { name: "g2", bucket: "working", group: "g" },
      ]),
    ).toEqual(["g1:working", "g2:working", "b:working", "a:done"]);
  });
});

describe("sidebarBoardBucket", () => {
  it("puts a thread waiting on an action only the user can take under Needs you", () => {
    const thread = {
      hasPendingApprovals: false,
      hasPendingUserInput: true,
      pendingSubagentRequest: null,
      pendingGuestMessageCount: 0,
      runtime: null,
      blockedOnThreadWait: false,
      connectionPhase: "connected",
      remoteWorking: false,
      pendingBackgroundTasks: [{ needsUserAction: true }],
      latestRun: null,
    } as unknown as Parameters<typeof sidebarBoardBucket>[0];
    expect(sidebarBoardBucket(thread)).toBe("attention");
  });
});
