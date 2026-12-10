import streamDeck, { action, SingletonAction } from "@elgato/streamdeck";
import type { KeyAction, KeyUpEvent, SendToPluginEvent, WillAppearEvent } from "@elgato/streamdeck";
import { KeyPainter } from "../face/key-painter";
import type { TokenFace } from "../face/other-faces";
import { renderSummaryLoading, renderSummaryStale, renderSummaryToken, type StaleNotice, SUMMARY_NAMES } from "../face/summary/connection";
import { isSummaryAnimated, renderSummary, type SummaryData, type SummaryStyle, summaryStyleOf } from "../face/summary/index";
import { keyImage } from "../face/svg";
import type { PullRequest } from "../prs/pull-request";
import { warnOnFailure } from "../log";
import type { PollIssue } from "../poller";
import type { PrStatus, StatusView } from "../pr-status";
import { bundledProfileOf, type ListKind, SUMMARY_ACTION_UUIDS } from "../profiles";
import { answerPropertyInspector, type PropertyInspectorRequest } from "../property-inspector";
import { formatClock, noticeOf } from "../prs/notices";
import { summarizeDeploy, summarizeMine, summarizeReview } from "../prs/summary";
import type { GlobalSettings, KeySettings } from "../settings";
import { tokenPageOf } from "./slot-action";

// A face with a notice is stale: the key shows it dimmed, with the notice below.
type SummaryFace =
  | { kind: "token"; face: TokenFace }
  | { kind: "loading"; notice: StaleNotice | null }
  | { kind: "summary"; data: SummaryData; notice: StaleNotice | null };

const STYLE_SETTINGS: Record<ListKind, keyof GlobalSettings> = { mine: "mineStyle", deploy: "deployStyle", review: "reviewStyle" };

/**
 * A key that counts the pull requests of one list. Every key of the action shows the same face.
 * A press switches the deck to the bundled profile of the list.
 */
abstract class SummaryAction extends SingletonAction<KeySettings> implements StatusView {
  protected abstract readonly kind: ListKind;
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
      await warnOnFailure(streamDeck.system.openUrl(tokenPageOf(face.face)), "Opening the link");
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

  hasVisibleKeys(): boolean {
    return this.keys().length > 0;
  }

  isAnimating(): boolean {
    if (!this.hasVisibleKeys()) return false;
    const face = this.face();
    switch (face.kind) {
      case "token":
        return false;
      case "loading":
        return face.notice === null;
      case "summary":
        return face.notice === null && isSummaryAnimated(face.data);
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
    switch (face.kind) {
      case "token":
        return renderSummaryToken(this.name, face.face);
      case "loading":
        return this.drawn((frame) => renderSummaryLoading(this.name, frame), face.notice);
      case "summary": {
        const style = this.style();
        return this.drawn((frame) => renderSummary(face.data, style, frame), face.notice);
      }
    }
  }

  // A stale face is drawn at frame 0, so that it stays still.
  private drawn(draw: (frame: number) => string, notice: StaleNotice | null): string {
    return notice === null ? draw(this.status.frame) : renderSummaryStale(draw(0), this.name, notice);
  }

  // The token faces come from the PR snapshot. The Review key takes its pull requests from the review snapshot.
  private face(): SummaryFace {
    const { snapshot } = this.status;
    if (snapshot.kind === "noToken") return { kind: "token", face: "missing" };
    if (snapshot.kind === "tokenProblem") return { kind: "token", face: snapshot.problem };
    const source = this.kind === "review" ? this.status.reviewSnapshot : snapshot;
    if (source.kind === "waiting") return { kind: "loading", notice: staleNoticeOf(source.issue, null) };
    return { kind: "summary", data: this.summaryOf(source.prs), notice: staleNoticeOf(source.issue, source.updatedMs) };
  }

  private summaryOf(prs: PullRequest[]): SummaryData {
    switch (this.kind) {
      case "mine":
        return { kind: "mine", summary: summarizeMine(prs) };
      case "deploy":
        return { kind: "deploy", summary: summarizeDeploy(this.status.deployPrs()) };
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

function staleNoticeOf(issue: PollIssue | null, updatedMs: number | null): StaleNotice | null {
  if (issue?.kind === "rateLimited") return { kind: "paused", untilText: `until ${formatClock(issue.untilMs)}` };
  const text = noticeOf(issue, updatedMs, Date.now());
  return text === null ? null : { kind: "offline", text };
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
