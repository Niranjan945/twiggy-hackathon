import { expect, it } from "vitest";
import { confirmTarget, describeTarget } from "./target.ts";

const url = "postgresql://owner:s3cret@db.example.test/shop?sslmode=verify-full";

it("reports the host and database the driver resolves, without credentials", () => {
  expect(describeTarget(url)).toBe("db.example.test/shop");
  expect(describeTarget("postgresql://owner:s3cret@127.0.0.1:6000/shop")).toBe("127.0.0.1:6000/shop");
  expect(describeTarget(`${url}&host=other.example.test`)).toBe("other.example.test/shop");
});

it("continues only when the command line names the same target", () => {
  expect(() => confirmTarget(url, [])).toThrow("Stopped before connecting");
  expect(() => confirmTarget(url, ["--target", "db.example.test/other"])).toThrow("Stopped before connecting");
  expect(() => confirmTarget(url, ["--target", "db.example.test/shop"])).not.toThrow();
});
