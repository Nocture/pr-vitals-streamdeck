import streamDeck from "@elgato/streamdeck";
import type { JiraState, TokenState } from "./account";
import { BUILD_LABEL } from "./build";
import { guideFaces } from "./face/guide-faces";
import { DEFAULT_SUMMARY_STYLES } from "./face/summary/index";
import type { PrSourceOption, TokenFace } from "./hosts/host-source";
import type { AccountChoice } from "./prs/list-state";
import { type Host, HOSTS } from "./prs/pull-request";

export type PropertyInspectorRequest =
  | { event: "openTokenPage"; host: Host }
  | { event: "getBuild" }
  | { event: "getAccount" }
  | { event: "getGuideFaces" }
  | { event: "setRepoColor"; repo: string; color: string }
  | { event: "setSourceShown"; host: Host; id: string; isShown: boolean };

/** The part of one host on the Account tab, the footer and Show PRs from. */
export type HostAccountView = {
  host: Host;
  name: string;
  token: TokenState;
  sources: PrSourceOption[];
  updatedMs: number | null;
  pollIntervalMs: number;
};

/** What the account part of every settings page shows. The plugin sends it on request and after each change. */
export type AccountView = {
  hosts: HostAccountView[];
  // Whether the page shows Show PRs from.
  hasSourceChoice: boolean;
  jira: JiraState;
  jiraProjectCount: number | null;
  jiraUpdatedMs: number | null;
};

const MIN_SOURCES_TO_PICK = 2;

// One shown source leaves nothing to pick. One hidden source needs its box, or the user can never show it.
export function hasSourceChoice(hosts: HostAccountView[]): boolean {
  const sources = hosts.flatMap((host) => host.sources);
  return sources.length >= MIN_SOURCES_TO_PICK || sources.some((source) => !source.isShown);
}

export interface PropertyInspectorHost {
  // An open settings page needs the account even while no key shows data.
  activateAccount(): void;
  accountView(): AccountView;
  setRepoColor(repo: string, color: string): Promise<void>;
  setSourceShown(host: Host, id: string, isShown: boolean): Promise<void>;
  tokenPageOf(host: Host | null, face: TokenFace): string;
  capFor(choice: AccountChoice): Host | null;
}

// The page is plain JavaScript, so a request can name any host.
function isHost(value: unknown): value is Host {
  return (HOSTS as readonly unknown[]).includes(value);
}

export async function answerPropertyInspector(request: PropertyInspectorRequest, status: PropertyInspectorHost): Promise<void> {
  switch (request.event) {
    case "getBuild":
      await streamDeck.ui.sendToPropertyInspector({ event: "build", label: BUILD_LABEL });
      break;
    case "openTokenPage":
      if (isHost(request.host)) await streamDeck.system.openUrl(status.tokenPageOf(request.host, "missing"));
      break;
    case "getAccount":
      status.activateAccount();
      await sendAccount(status.accountView());
      break;
    case "getGuideFaces":
      await streamDeck.ui.sendToPropertyInspector({ event: "guideFaces", faces: guideFaces(status.capFor("all")), defaultStyles: DEFAULT_SUMMARY_STYLES });
      break;
    case "setRepoColor":
      await status.setRepoColor(request.repo, request.color);
      break;
    case "setSourceShown":
      if (isHost(request.host)) await status.setSourceShown(request.host, request.id, request.isShown);
      break;
  }
}

// Stream Deck drops the message when no settings page of the plugin is open.
export function sendAccount(view: AccountView): Promise<void> {
  return streamDeck.ui.sendToPropertyInspector({ event: "account", ...view });
}
