import { expect, it } from "vitest";
import { startMonthToShow } from "@/lib/dates";

it("表示の外にあるときだけ、見えるところまで動かす", () => {
  const f = (from: string, to = from) => startMonthToShow("2027-01", 6, from, to);
  expect(f("2027-03-15")).toBe("2027-01");
  expect(f("2026-12-29")).toBe("2026-12");
  expect(f("2027-08-10")).toBe("2027-03");
  // 一部でも見えていれば動かさない
  expect(f("2026-12-29", "2027-01-28")).toBe("2027-01");
});
