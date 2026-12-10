import streamDeck, { action, SingletonAction } from "@elgato/streamdeck";
import type { KeyAction, KeyUpEvent, SendToPluginEvent, WillAppearEvent } from "@elgato/streamdeck";
import { KeyPainter } from "../face/key-painter";
import { renderSummaryLoading, renderSummaryNotice, renderSummaryToken, type StaleNotice, SUMMARY_NAMES } from "../face/summary/connection";
import { isSummaryAnimated, renderSummary, type SummaryData, type SummaryStyle, summaryStyleOf } from "../face/summary/index";
import { keyImage } from "../face/svg";
import type { TokenFace } from "../hosts/host-source";
import type { Host, PullRequest } from "../prs/pull-request";
import { warnOnFailure } from "../log";
import type { PrStatus, StatusView } from "../pr-status";
import { bundledProfileOf, type ListKind, SUMMARY_ACTION_UUIDS } from "../profiles";
import { answerPropertyInspector, type PropertyInspectorRequest } from "../property-inspector";
import { type AccountChoice, hasOnlyOldData, type HostNotice } from "../prs/list-state";
import { formatClock, noticeText } from "../prs/notices";
import { summarizeDeploy, summarizeMine, summarizeReview } from "../prs/summary";
import type { GlobalSettings, KeySettings } from "../settings";

// A notice shows in a strip below the face. A dimmed face shows only old data, so it stays still.
type SummaryFace =
  | { kind: "token"; host: Host | null; face: TokenFace }
  | { kind: "loading"; notice: HostNotice | null }
  | { kind: "summary"; data: SummaryData; notice: HostNotice | null; isDimmed: boolean };

const STYLE_SETTINGS: Record<ListKind, keyof GlobalSettings> = { mine: "mineStyle", deploy: "deployStyle", review: "reviewStyle" };

/**
 * A key that counts the pull requests of one list. Every key of the action shows the same face.
 * A press switches the deck to the bundled profile of the list.
 */
abstract class SummaryAction extends SingletonAction<KeySettings> implements StatusView {
  protected abstract readonly kind: ListKind;
  private readonly choice: AccountChoice = "all";
  private readonly painter = new KeyPainter();

  constructor(private readonly status: PrStatus) {
    super();
    status.addView(this);
  }

  override onWillAppear(ev: WillAppearEvent<KeySettings>): void {
    this.painter.forget(ev.action.id);
    this.status.keysChanged();
  }

  override onWillDisappear(): void {
    this.status.keysChanged();
  }

  override async onKeyUp(ev: KeyUpEvent<KeySettings>): Promise<void> {
    const face = this.face();
    if (face.kind === "token") {
      await warnOnFailure(streamDeck.system.openUrl(this.status.tokenPageOf(face.host, face.face)), "Opening the link");
      return;
    }
    const { device } = ev.action;
    const profile = bundledProfileOf(this.kind, device.type);
    if (profile === null) {
      streamDeck.logger.info(`No bundled profile for device type ${device.type}`);
      return;
    }
    await warnOnFailure(streamDeck.profiles.switchToProfile(device.id, profile), "Switching the profile");
  }

  override async onSendToPlugin(ev: SendToPluginEvent<PropertyInspectorRequest, KeySettings>): Promise<void> {
    await warnOnFailure(answerPropertyInspector(ev.payload, this.status), "Answering the settings page");
  }

  shownChoices(): AccountChoice[] {
    return this.keys().length > 0 ? [this.choice] : [];
  }

  isAnimating(): boolean {
    if (this.keys().length === 0) return false;
    const face = this.face();
    switch (face.kind) {
      case "token":
        return false;
      case "loading":
        return face.notice === null;
      case "summary":
        return !face.isDimmed && isSummaryAnimated(face.data);
    }
  }

  async redraw(): Promise<void> {
    const keys = this.keys();
    if (keys.length === 0) return;
    const image = keyImage(this.render(this.face()));
    for (const key of keys) await warnOnFailure(this.painter.paint(key, image), `Painting key ${key.id}`);
  }

  private get name(): string {
    return SUMMARY_NAMES[this.kind];
  }

  private render(face: SummaryFace): string {
    const cap = this.status.capFor(this.choice);
    switch (face.kind) {
      case "token":
        return renderSummaryToken(this.name, face.face, this.status.hostNameOf(face.host), cap);
      case "loading":
        // A loading face with a notice is always dimmed.
        return this.drawn((frame) => renderSummaryLoading(this.name, frame, cap), face.notice, true, cap);
      case "summary": {
        const style = this.style();
        return this.drawn((frame) => renderSummary(face.data, style, frame, cap), face.notice, face.isDimmed, cap);
      }
    }
  }

  // A dimmed face is drawn at frame 0, so that it stays still.
  private drawn(draw: (frame: number) => string, notice: HostNotice | null, isDimmed: boolean, cap: Host | null): string {
    if (notice === null) return draw(this.status.frame);
    const face = draw(isDimmed ? 0 : this.status.frame);
    return renderSummaryNotice(face, this.name, stripNoticeOf(notice), this.status.hostNameOf(notice.host), isDimmed, cap);
  }

  // A key shows the first notice.
  private face(): SummaryFace {
    const state = this.status.listState(this.kind, this.choice);
    switch (state.kind) {
      case "token":
        return { kind: "token", host: state.host, face: state.face };
      case "waiting":
        return { kind: "loading", notice: state.notice };
      case "ready": {
        const isDimmed = hasOnlyOldData(state.notices, this.status.hostsOf(this.choice));
        return { kind: "summary", data: this.summaryOf(state.prs), notice: state.notices[0] ?? null, isDimmed };
      }
    }
  }

  private summaryOf(prs: PullRequest[]): SummaryData {
    switch (this.kind) {
      case "mine":
        return { kind: "mine", summary: summarizeMine(prs) };
      case "deploy":
        return { kind: "deploy", summary: summarizeDeploy(prs) };
      case "review":
        return { kind: "review", summary: summarizeReview(prs) };
    }
  }

  private style(): SummaryStyle {
    return summaryStyleOf(this.status.settings[STYLE_SETTINGS[this.kind]], this.kind);
  }

  private keys(): KeyAction<KeySettings>[] {
    const keys: KeyAction<KeySettings>[] = [];
    for (const instance of this.actions) {
      if (instance.isKey()) keys.push(instance);
    }
    return keys;
  }
}

// The strip shows a pause with its sign and the end of the pause, as the strip of one host always did.
function stripNoticeOf(notice: HostNotice): StaleNotice {
  if (notice.kind === "paused") return { kind: "paused", untilText: `until ${formatClock(notice.untilMs)}` };
  return { kind: "text", text: noticeText(notice, Date.now()) };
}

@action({ UUID: SUMMARY_ACTION_UUIDS.mine })
export class SummaryMineAction extends SummaryAction {
  protected readonly kind = "mine";
}

@action({ UUID: SUMMARY_ACTION_UUIDS.deploy })
export class SummaryDeployAction extends SummaryAction {
  protected readonly kind = "deploy";
}

@action({ UUID: SUMMARY_ACTION_UUIDS.review })
export class SummaryReviewAction extends SummaryAction {
  protected readonly kind = "review";

  constructor(status: PrStatus) {
    super(status);
    status.addReviewView(this);
  }
}
