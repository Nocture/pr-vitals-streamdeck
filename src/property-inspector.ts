import streamDeck from "@elgato/streamdeck";
import type { JiraState, TokenState } from "./account";
import { BUILD_LABEL } from "./build";
import { guideFaces } from "./face/guide-faces";
import { DEFAULT_SUMMARY_STYLES } from "./face/summary/index";
import { TOKEN_PAGE_URL } from "./github/token-pages";
import type { PrSourceOption } from "./hosts/host-source";
import type { AccountChoice } from "./prs/list-state";
import type { Host } from "./prs/pull-request";

export type PropertyInspectorRequest =
  | { event: "openTokenPage" }
  | { event: "getBuild" }
  | { event: "getAccount" }
  | { event: "getGuideFaces" }
  | { event: "setRepoColor"; repo: string; color: string }
  | { event: "setSourceShown"; id: string; isShown: boolean };

/** What the account part of every settings page shows. The plugin sends it on request and after each change. */
export type AccountView = {
  token: TokenState;
  jira: JiraState;
  jiraProjectCount: number | null;
  sources: PrSourceOption[];
  updatedMs: number | null;
  pollIntervalMs: number;
  jiraUpdatedMs: number | null;
};

export interface PropertyInspectorHost {
  // An open settings page needs the account even while no key shows data.
  activateAccount(): void;
  accountView(): AccountView;
  setRepoColor(repo: string, color: string): Promise<void>;
  setSourceShown(id: string, isShown: boolean): Promise<void>;
  capFor(choice: AccountChoice): Host | null;
}

export async function answerPropertyInspector(request: PropertyInspectorRequest, host: PropertyInspectorHost): Promise<void> {
  switch (request.event) {
    case "getBuild":
      await streamDeck.ui.sendToPropertyInspector({ event: "build", label: BUILD_LABEL });
      break;
    case "openTokenPage":
      await streamDeck.system.openUrl(TOKEN_PAGE_URL);
      break;
    case "getAccount":
      host.activateAccount();
      await sendAccount(host.accountView());
      break;
    case "getGuideFaces":
      await streamDeck.ui.sendToPropertyInspector({ event: "guideFaces", faces: guideFaces(host.capFor("all")), defaultStyles: DEFAULT_SUMMARY_STYLES });
      break;
    case "setRepoColor":
      await host.setRepoColor(request.repo, request.color);
      break;
    case "setSourceShown":
      await host.setSourceShown(request.id, request.isShown);
      break;
  }
}

// Stream Deck drops the message when no settings page of the plugin is open.
export function sendAccount(view: AccountView): Promise<void> {
  return streamDeck.ui.sendToPropertyInspector({ event: "account", ...view });
}
