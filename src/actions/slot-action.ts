import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import type { DidReceiveSettingsEvent, KeyAction, KeyUpEvent, SendToPluginEvent, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";
import { KeyPainter } from "../face/key-painter";
import {
  renderEmptySlot,
  renderHostNotice,
  type JiraWindowKind,
  renderJiraWindow,
  renderNoData,
  renderNothingApproved,
  renderNothingToReview,
  renderOverflow,
  renderTokenFace,
} from "../face/other-faces";
import { isAnimated, renderPrKey } from "../face/pr-face";
import { keyImage } from "../face/svg";
import type { TokenFace } from "../hosts/host-source";
import { HOST_NAMES, type Host, type PullRequest } from "../prs/pull-request";
import { REDRAW_LABEL, warnOnFailure } from "../log";
import type { PrStatus, StatusView } from "../pr-status";
import type { ListKind } from "../profiles";
import { answerPropertyInspector, type PropertyInspectorRequest } from "../property-inspector";
import { type AccountChoice, hasNoData, type HostNotice, type ListState } from "../prs/list-state";
import { noticeText } from "../prs/notices";
import { orderSlotKeys, type SlotContent, type SlotKey, slotContents } from "../prs/slots";
import { type KeyAccount, keyAccountOf, type KeySettings } from "../settings";

export const JIRA_WINDOW_MS = 3_000;
const SECOND_MS = 1_000;
const HTTPS_PROTOCOL = "https:";

type SlotFace =
  | SlotContent
  | { kind: "nothingApproved" }
  | { kind: "nothingToReview" }
  | { kind: "token"; host: Host | null; face: TokenFace }
  | { kind: "noData"; notice: HostNotice };
type Slot = { key: KeyAction<KeySettings>; choice: AccountChoice; face: SlotFace };
type JiraWindow = { pr: PullRequest; secondsLeft: number; ticker: ReturnType<typeof setInterval> };

const EMPTY: SlotFace = { kind: "empty" };
const EMPTY_LIST_FACES: Record<ListKind, SlotFace> = {
  mine: EMPTY,
  deploy: { kind: "nothingApproved" },
  review: { kind: "nothingToReview" },
};

/**
 * A key that fills itself with one pull request of a list. The slot keys of an action that show the same account
 * form a group, and each group shows its list in key order. A press opens the pull request and opens the Jira window
 * of the key: for JIRA_WINDOW_MS the key counts down, and a second press opens the Jira ticket of that pull request.
 */
export abstract class SlotAction extends SingletonAction<KeySettings> implements StatusView {
  protected abstract readonly list: ListKind;
  // The settings of each visible key, by key id, from its events.
  private readonly keySettings = new Map<string, KeySettings>();
  private readonly painter = new KeyPainter();
  private readonly jiraWindows = new Map<string, JiraWindow>();

  constructor(private readonly status: PrStatus) {
    super();
    status.addView(this);
  }

  override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
    this.painter.forget(ev.action.id);
    this.keySettings.set(ev.action.id, ev.payload.settings);
    this.status.keysChanged();
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
    this.keySettings.set(ev.action.id, ev.payload.settings);
    this.status.keysChanged();
  }

  override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
    this.closeJiraWindow(ev.action.id);
    this.keySettings.delete(ev.action.id);
    this.status.keysChanged();
  }

  override async onKeyUp(ev: KeyUpEvent<KeySettings>): Promise<void> {
    for (const url of this.press(ev.action.id).filter(isHttpsLink)) await warnOnFailure(streamDeck.system.openUrl(url), "Opening the link");
    await warnOnFailure(this.redraw(), REDRAW_LABEL);
  }

  override async onSendToPlugin(ev: SendToPluginEvent<PropertyInspectorRequest, KeySettings>): Promise<void> {
    await warnOnFailure(answerPropertyInspector(ev.payload, this.status), "Answering the settings page");
  }

  shownChoices(): AccountChoice[] {
    return [...new Set(this.slotKeys().map((key) => this.choiceOf(key)))];
  }

  hasKeysOn(deviceId: string): boolean {
    return this.slotKeys().some((key) => key.device.id === deviceId);
  }

  /** The choice of the follow keys of this list on the deck, or null when the deck has no follow key of this list. */
  accountOn(deviceId: string): AccountChoice | null {
    const hasFollowKey = this.slotKeys().some((key) => key.device.id === deviceId && this.accountOf(key) === "follow");
    return hasFollowKey ? this.status.accountFor("follow", deviceId, this.list) : null;
  }

  isAnimating(): boolean {
    return this.slots().some(({ choice, face }) => face.kind === "pr" && isAnimated(this.status.viewOf(face.pr, choice)));
  }

  // A key in its Jira window keeps its Jira face.
  async redraw(): Promise<void> {
    for (const slot of this.slots()) {
      const jiraWindow = this.jiraWindows.get(slot.key.id);
      const svg = jiraWindow === undefined ? this.render(slot) : this.renderJiraWindowOf(jiraWindow);
      await warnOnFailure(this.painter.paint(slot.key, keyImage(svg)), `Painting key ${slot.key.id}`);
    }
  }

  // Returns the links that the press opens. A press in the Jira window closes it. A press on a pull request opens one.
  private press(keyId: string): string[] {
    const jiraWindow = this.jiraWindows.get(keyId);
    if (jiraWindow !== undefined) {
      this.closeJiraWindow(keyId);
      const jiraUrl = this.status.jiraUrlOf(jiraWindow.pr);
      return jiraUrl === null ? [] : [jiraUrl];
    }
    const slot = this.slots().find(({ key }) => key.id === keyId);
    if (slot === undefined) return [];
    if (slot.face.kind === "pr") this.openJiraWindow(keyId, slot.face.pr);
    return this.urlsOf(slot);
  }

  private openJiraWindow(keyId: string, pr: PullRequest): void {
    const jiraWindow: JiraWindow = {
      pr,
      secondsLeft: JIRA_WINDOW_MS / SECOND_MS,
      ticker: setInterval(() => {
        jiraWindow.secondsLeft -= 1;
        if (jiraWindow.secondsLeft === 0) this.closeJiraWindow(keyId);
        void warnOnFailure(this.redraw(), REDRAW_LABEL);
      }, SECOND_MS),
    };
    this.jiraWindows.set(keyId, jiraWindow);
  }

  private closeJiraWindow(keyId: string): void {
    clearInterval(this.jiraWindows.get(keyId)?.ticker);
    this.jiraWindows.delete(keyId);
  }

  private urlsOf({ choice, face }: Slot): string[] {
    switch (face.kind) {
      case "pr":
        return [face.pr.url];
      case "overflow":
      case "nothingApproved":
      case "nothingToReview":
        return this.status.listUrls(this.list, choice);
      case "token":
        return [this.status.tokenPageOf(face.host, face.face)];
      case "notice":
        return face.notice.kind === "token" ? [this.status.tokenPageOf(face.notice.host, face.notice.face)] : [];
      case "noData":
      case "empty":
        return [];
    }
  }

  private renderJiraWindowOf({ pr, secondsLeft }: JiraWindow): string {
    return renderJiraWindow(this.jiraWindowKindOf(pr), secondsLeft);
  }

  private jiraWindowKindOf(pr: PullRequest): JiraWindowKind {
    if (this.status.ticketOf(pr) === null) return "noTicket";
    return this.status.jiraUrlOf(pr) === null ? "noSite" : "ticket";
  }

  private render({ choice, face }: Slot): string {
    switch (face.kind) {
      case "pr":
        return renderPrKey(this.status.viewOf(face.pr, choice), this.status.frame);
      case "overflow": {
        const cap = this.status.capFor(choice);
        return renderOverflow(face.count, cap === null ? null : HOST_NAMES[cap]);
      }
      case "nothingApproved":
        return renderNothingApproved();
      case "nothingToReview":
        return renderNothingToReview();
      case "token":
        return renderTokenFace(face.face, this.status.hostNameOf(face.host, choice));
      case "notice": {
        const { notice } = face;
        return renderHostNotice(this.status.hostNameOf(notice.host, choice), noticeText(notice, Date.now()), notice.kind === "token");
      }
      case "noData":
        return renderNoData(noticeText(face.notice, Date.now()));
      case "empty":
        return renderEmptySlot();
    }
  }

  private accountOf(key: KeyAction<KeySettings>): KeyAccount {
    return keyAccountOf(this.keySettings.get(key.id));
  }

  // A follow key takes the choice that the deck saved last, so a saved choice moves it on the next redraw.
  private choiceOf(key: KeyAction<KeySettings>): AccountChoice {
    return this.status.accountFor(this.accountOf(key), key.device.id, this.list);
  }

  // The account that the key shows. With one set-up host, a key for all accounts shows that host.
  private shownAccountOf(key: KeyAction<KeySettings>): AccountChoice {
    const choice = this.choiceOf(key);
    return this.status.capFor(choice) ?? choice;
  }

  // Each group keeps the key order, and fills its keys from the start of the list of the account that it shows.
  private slots(): Slot[] {
    const groups = Map.groupBy(this.slotKeys(), (key) => this.shownAccountOf(key));
    return [...groups].flatMap(([choice, keys]) => {
      const faces = this.groupFaces(choice, keys.length);
      return keys.map((key, index) => ({ key, choice, face: faces[index] }));
    });
  }

  // A key in a multi-action has no coordinates. It takes no slot and shifts no other key.
  private slotKeys(): KeyAction<KeySettings>[] {
    const keys: (SlotKey & { key: KeyAction<KeySettings> })[] = [];
    for (const instance of this.actions) {
      if (!instance.isKey() || instance.coordinates === undefined) continue;
      const { row, column } = instance.coordinates;
      keys.push({ id: instance.id, deviceId: instance.device.id, row, column, key: instance });
    }
    return orderSlotKeys(keys).map(({ key }) => key);
  }

  private groupFaces(choice: AccountChoice, slotCount: number): SlotFace[] {
    const state = this.status.listState(this.list, choice);
    switch (state.kind) {
      case "token":
        return firstSlotFaces(slotCount, { kind: "token", host: state.host, face: state.face });
      case "waiting":
        return firstSlotFaces(slotCount, state.notice === null ? EMPTY : { kind: "noData", notice: state.notice });
      case "ready":
        return this.readyFaces(state, choice, slotCount);
    }
  }

  // A notice without data takes the last key. Without pull requests, the notice of a group for one account means that
  // the list proves nothing, so the first key says "No data". A notice that names its host takes the last key, and the
  // first key shows the empty list of the other host. My PRs never had an empty-list face, so only a host without data
  // counts.
  private readyFaces(
    { prs, totalCount, notices }: Extract<ListState, { kind: "ready" }>,
    choice: AccountChoice,
    slotCount: number,
  ): SlotFace[] {
    const noDataNotice = notices.find(hasNoData) ?? null;
    if (prs.length > 0) return slotContents(prs, slotCount, totalCount, noDataNotice);
    const notice = this.list === "mine" ? noDataNotice : (notices[0] ?? null);
    const emptyList = EMPTY_LIST_FACES[this.list];
    if (notice === null) return firstSlotFaces(slotCount, emptyList);
    if (this.status.hostNameOf(notice.host, choice) === null) return firstSlotFaces(slotCount, { kind: "noData", notice });
    return [...firstSlotFaces(slotCount - 1, emptyList), { kind: "notice", notice }];
  }
}

// The link of a pull request comes from the answer of its host, and the system also starts a program from a link.
function isHttpsLink(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === HTTPS_PROTOCOL;
}

// The first slot shows the face. The other slots are empty.
function firstSlotFaces(slotCount: number, face: SlotFace): SlotFace[] {
  return Array.from({ length: slotCount }, (_, index) => (index === 0 ? face : EMPTY));
}
