import streamDeck from "@elgato/streamdeck";
import { messageOf, warnOnFailure } from "./log";
import type { ListKind } from "./profiles";
import type { AccountChoice } from "./prs/list-state";
import { assignRepoColors, fallbackRepoColor } from "./prs/repo-colors";
import {
  type GlobalSettings,
  loadGlobalSettings,
  type OpenedAccounts,
  REPO_COLOR_PATTERN,
  saveGlobalSettings,
  validOpenedAccounts,
  validOwnerChoices,
  validRepoColors,
  validWorkspaceChoices,
} from "./settings";

export const SETTINGS_RETRY_MS = 5_000;

/**
 * The global settings. Only the plugin writes four fields: repoColors, ownerChoices, workspaceChoices and
 * openedAccounts. After the first load, the plugin's copy of these fields wins. A write that drops or changes them gets them back.
 */
export class SettingsStore {
  private currentSettings: GlobalSettings = {};
  private repoColors: Record<string, string> = {};
  private currentOwnerChoices: Record<string, boolean> = {};
  private currentWorkspaceChoices: Record<string, boolean> = {};
  private currentOpenedAccounts: OpenedAccounts = {};
  private isLoaded = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  // onReceive runs after the first load and after each settings event.
  constructor(private readonly onReceive: () => void) {}

  get settings(): GlobalSettings {
    return this.currentSettings;
  }

  get ownerChoices(): Record<string, boolean> {
    return this.currentOwnerChoices;
  }

  get workspaceChoices(): Record<string, boolean> {
    return this.currentWorkspaceChoices;
  }

  // The account that the last pressed summary key of the deck had for the list.
  openedAccount(deviceId: string, list: ListKind): AccountChoice {
    return (Object.hasOwn(this.currentOpenedAccounts, deviceId) && this.currentOpenedAccounts[deviceId][list]) || "all";
  }

  repoColor(repo: string): string {
    return Object.hasOwn(this.repoColors, repo) ? this.repoColors[repo] : fallbackRepoColor;
  }

  async start(): Promise<void> {
    streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => this.receive(ev.settings));
    await this.load();
  }

  // Returns whether the colour was saved. Only a repo that already has a colour can get another one.
  setRepoColor(repo: string, color: string): boolean {
    if (!this.isLoaded || !Object.hasOwn(this.repoColors, repo) || !REPO_COLOR_PATTERN.test(color)) return false;
    this.repoColors = Object.assign(Object.create(null), this.repoColors, { [repo]: color.toLowerCase() });
    this.saveOwnedFields();
    return true;
  }

  // Returns whether the choice was saved. The caller checks that the login is a known owner.
  setOwnerShown(login: string, isShown: boolean): boolean {
    if (!this.isLoaded || typeof isShown !== "boolean") return false;
    this.currentOwnerChoices = { ...this.currentOwnerChoices, [login]: isShown };
    this.saveOwnedFields();
    return true;
  }

  // Returns whether the choice was saved. The caller checks that the slug is a known workspace.
  setWorkspaceShown(slug: string, isShown: boolean): boolean {
    if (!this.isLoaded || typeof isShown !== "boolean") return false;
    this.currentWorkspaceChoices = { ...this.currentWorkspaceChoices, [slug]: isShown };
    this.saveOwnedFields();
    return true;
  }

  setOpenedAccount(deviceId: string, list: ListKind, choice: AccountChoice): void {
    if (!this.isLoaded || this.openedAccount(deviceId, list) === choice) return;
    const lists = Object.hasOwn(this.currentOpenedAccounts, deviceId) ? this.currentOpenedAccounts[deviceId] : {};
    this.currentOpenedAccounts = Object.assign(Object.create(null), this.currentOpenedAccounts, {
      [deviceId]: { ...lists, [list]: choice },
    });
    this.saveOwnedFields();
  }

  colorNewRepos(repos: string[]): void {
    const colors = assignRepoColors(repos, this.repoColors);
    if (Object.keys(colors).length === Object.keys(this.repoColors).length) return;
    this.repoColors = colors;
    this.saveOwnedFields();
  }

  private async load(): Promise<void> {
    try {
      this.receive(await loadGlobalSettings());
    } catch (error) {
      streamDeck.logger.warn(`Settings load failed: ${messageOf(error)}`);
      if (this.isLoaded) return;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.load();
      }, SETTINGS_RETRY_MS);
    }
  }

  private receive(settings: GlobalSettings): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.apply(settings);
    this.onReceive();
  }

  private apply(settings: GlobalSettings): void {
    if (!this.isLoaded) {
      this.isLoaded = true;
      this.repoColors = Object.assign(Object.create(null), validRepoColors(settings.repoColors));
      this.currentOwnerChoices = validOwnerChoices(settings.ownerChoices);
      this.currentWorkspaceChoices = validWorkspaceChoices(settings.workspaceChoices);
      this.currentOpenedAccounts = validOpenedAccounts(settings.openedAccounts);
      this.currentSettings = settings;
    } else if (this.isOwnedFieldsChanged(settings)) {
      this.saveOwnedFields(settings);
    } else {
      this.currentSettings = settings;
    }
  }

  private isOwnedFieldsChanged(settings: GlobalSettings): boolean {
    return (
      !isSameRecord(settings.repoColors, this.repoColors) ||
      !isSameRecord(settings.ownerChoices, this.currentOwnerChoices) ||
      !isSameRecord(settings.workspaceChoices, this.currentWorkspaceChoices) ||
      !isSameOpenedAccounts(settings.openedAccounts, this.currentOpenedAccounts)
    );
  }

  private saveOwnedFields(base: GlobalSettings = this.currentSettings): void {
    this.currentSettings = { ...base, repoColors: this.repoColors,
      ownerChoices: this.currentOwnerChoices,
      workspaceChoices: this.currentWorkspaceChoices,
      openedAccounts: this.currentOpenedAccounts,
    };
    void warnOnFailure(saveGlobalSettings(this.currentSettings), "Settings save");
  }
}

// A missing record counts as empty. The key order does not count.
function isSameRecord<Value>(incoming: Record<string, Value> | undefined, current: Record<string, Value>): boolean {
  const incomingKeys = Object.keys(incoming ?? {});
  return incomingKeys.length === Object.keys(current).length && incomingKeys.every((key) => incoming?.[key] === current[key]);
}

function isSameOpenedAccounts(incoming: OpenedAccounts | undefined, current: OpenedAccounts): boolean {
  const incomingDevices = Object.keys(incoming ?? {});
  return (
    incomingDevices.length === Object.keys(current).length &&
    incomingDevices.every((deviceId) => Object.hasOwn(current, deviceId) && isSameRecord(incoming?.[deviceId], current[deviceId]))
  );
}
