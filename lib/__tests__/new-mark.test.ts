import { describe, expect, it } from "vitest";
import { isNew } from "@/lib/new-mark";

describe("NEW の目印", () => {
  const at = (created_at: string) => ({ created_at });

  it("追加から3営業日たったら消える", () => {
    // 2027-01-12（火）に追加 → 13・14 は出る、15（金）で3営業日
    const x = at("2027-01-12T10:00:00+09:00");
    expect(isNew(x, "2027-01-12")).toBe(true);
    expect(isNew(x, "2027-01-14")).toBe(true);
    expect(isNew(x, "2027-01-15")).toBe(false);
  });

  it("年末年始は数えない", () => {
    const x = at("2026-12-30T10:00:00+09:00");
    expect(isNew(x, "2027-01-05")).toBe(true);
    expect(isNew(x, "2027-01-06")).toBe(false);
  });

  it("本番に入れる前に追加したものと、完了したものには付けない", () => {
    expect(isNew(at("2026-12-29T10:00:00+09:00"), "2026-12-29")).toBe(false);
    expect(isNew({ created_at: "2027-01-12T10:00:00+09:00", status: "done" }, "2027-01-12")).toBe(false);
  });
});
