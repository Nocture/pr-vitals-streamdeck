import { describe, expect, test, vi } from "vitest";
import { githubTokenOf, jiraSiteHost, validOwnerChoices, validRepoColors } from "./settings";

vi.mock("@elgato/streamdeck", async () => (await import("./test-support")).streamDeckMock);

test("a token of spaces counts as no token", () => {
  expect(githubTokenOf({ githubToken: "   " })).toBeNull();
});

test("removes whitespace and control characters from the token", () => {
  expect(githubTokenOf({ githubToken: " ghp_ab\u0000c\r\nd\te\u007f " })).toBe("ghp_abcde");
});

test("ignores saved colours that are not #rrggbb", () => {
  const saved = { billing: "#38BDF8", webshop: 'red"/><x', constructor: "#fb923c", web: 7 };
  expect(validRepoColors(saved)).toEqual({ billing: "#38bdf8", constructor: "#fb923c" });
});

test("keeps only boolean choices for GitHub logins", () => {
  // JSON.parse makes "__proto__" an own key. In an object literal it would set the prototype.
  const choices = validOwnerChoices(JSON.parse('{"Acme": false, "octo-1": true, "bad name": true, "constructor": "yes", "__proto__": true}'));
  expect({ ...choices }).toEqual({ Acme: false, "octo-1": true });
  expect({ ...validOwnerChoices("nope") }).toEqual({});
});

describe("jiraSiteHost", () => {
  test.each(["example.atlassian.net", "https://example.atlassian.net/", " http://example.atlassian.net// "])(
    "reads the host of %j",
    (site) => {
      expect(jiraSiteHost(site)).toBe("example.atlassian.net");
    },
  );

  test.each(["", undefined, "https://", "https:///", "file:///x", "foo://", "file://server", "ftp://host"])("has no host for %j", (site) => {
    expect(jiraSiteHost(site)).toBeNull();
  });
});
