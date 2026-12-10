import { expect, test } from "vitest";
import { isWorkspaceShown, shownWorkspaces, workspaceOptions } from "./workspaces";

test("a workspace is shown until the user unticks it", () => {
  expect(isWorkspaceShown("acme", {})).toBe(true);
  expect(isWorkspaceShown("acme", { acme: true })).toBe(true);
  expect(isWorkspaceShown("acme", { acme: false })).toBe(false);
});

test("keeps the shown workspaces in their order", () => {
  expect(shownWorkspaces(["acme", "beta", "zeta"], { beta: false, gone: false })).toEqual(["acme", "zeta"]);
});

test("offers every workspace of the user with its choice, and no workspace that the user left", () => {
  expect(workspaceOptions(["acme", "zeta"], { zeta: false, gone: true })).toEqual([
    { slug: "acme", isShown: true },
    { slug: "zeta", isShown: false },
  ]);
});
