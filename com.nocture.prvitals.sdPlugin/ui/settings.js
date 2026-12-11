// The settings page of every key: three tabs (This key, All keys and Account) and the footer.
// The plugin sends the account view (see AccountView in src/property-inspector.ts) and the example key faces.
// The data attributes of <body> hold the prefix of the action ids and the address of the docs.
{
  const { streamDeckClient, useGlobalSettings } = SDPIComponents;
  const { actionPrefix: ACTION_PREFIX, docsUrl: DOCS_URL } = document.body.dataset;
  const STYLES = [
    { value: "scoreboard", label: "Scoreboard" },
    { value: "signal", label: "Signal" },
    { value: "ledger", label: "Ledger" },
  ];
  const LISTS = ["mine", "deploy", "review"];
  const FOLLOW = "follow";
  const JIRA_REFUSALS = {
    noEmail: "Jira needs the email of your Atlassian account. Type it below.",
    token: "Jira refused the token. Check the token and its scope read:jira-work, or the email below.",
    expired: "Jira refused the token. It may have expired.",
  };
  const element = (id) => document.getElementById(id);
  const tabs = document.querySelectorAll("[data-tab]");
  const panels = document.querySelectorAll("[data-panel]");
  const accountTab = document.querySelector('[data-tab="account"]');
  // The elements of each host, by the host of the account view. Their ids start with the host.
  const hostParts = Object.fromEntries(
    ["github", "bitbucket"].map((host) => [
      host,
      {
        tokenStatus: element(`${host}-token-status`),
        tokenSteps: element(`${host}-token-steps`),
        sourcesHeading: element(`${host}-sources-heading`),
        sources: element(`${host}-sources`),
        accountLine: element(`${host}-account`),
        accountDot: element(`${host}-account-dot`),
        accountStatus: element(`${host}-account-status`),
      },
    ]),
  );
  const noAccount = element("no-account");
  const jiraPart = element("jira-part");
  const siteLine = element("site-line");
  const siteText = element("site-text");
  const siteChange = element("site-change");
  const siteField = element("site-field");
  const siteHint = element("site-hint");
  const jiraStatus = element("jira-status");
  const jiraHelp = element("jira-help");
  const emailPart = element("email-part");
  const sourcesPart = element("sources-part");
  const colorsPart = element("colors-part");
  const repoColors = element("repo-colors");
  const keysEmpty = element("keys-empty");
  const accountChoices = document.querySelectorAll("[data-account-choice]");
  const slotAccount = element("slot-account");
  const followHint = element("follow-hint");
  const build = element("build");

  let isTabChosen = false;
  let isSiteFieldWanted = false;
  let isEmailTyped = false;
  let isJiraRefused = false;
  let faces = {};
  // The values of the chips on screen, as JSON, by chip list. A refresh with the same values keeps the inputs,
  // so it never takes the focus, a click or an open colour picker.
  const shownChips = new Map();
  const styles = { mine: null, deploy: null, review: null };
  const defaultStyles = { mine: null, deploy: null, review: null };
  const styleSettings = {
    mine: useGlobalSettings("mineStyle", (value) => showStyle("mine", value)),
    deploy: useGlobalSettings("deployStyle", (value) => showStyle("deploy", value)),
    review: useGlobalSettings("reviewStyle", (value) => showStyle("review", value)),
  };

  const MS_PER_SECOND = 1000;
  const MS_PER_MINUTE = 60_000;
  const timeOf = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const intervalOf = (ms) => (ms <= MS_PER_MINUTE ? `${ms / MS_PER_SECOND} s` : `${ms / MS_PER_MINUTE} min`);

  function showChips(list, values, makeChip) {
    const json = JSON.stringify(values);
    if (shownChips.get(list) === json) return;
    shownChips.set(list, json);
    list.replaceChildren(...values.map(makeChip));
  }

  function showHint(line, text, tone = "") {
    line.hidden = text === "";
    line.textContent = text;
    line.className = tone === "" ? "hint" : `hint ${tone}`;
  }

  async function showPartsOfAction() {
    const { actionInfo } = await streamDeckClient.getConnectionInfo();
    const action = actionInfo.action.slice(ACTION_PREFIX.length);
    for (const part of document.querySelectorAll("[data-for]")) part.hidden = !part.dataset.for.split(" ").includes(action);
  }

  function selectTab(name) {
    for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.tab === name));
    for (const panel of panels) panel.hidden = panel.dataset.panel !== name;
  }

  // The All keys tab says why it is empty, as each of its parts shows only when it has something to set.
  function showKeysEmpty() {
    keysEmpty.hidden = !sourcesPart.hidden || !colorsPart.hidden;
  }

  // The footer: one line for each host with a token, or a line that asks for a token.
  function showFooter(hostViews) {
    const setUpViews = hostViews.filter((view) => view.token.kind !== "noToken");
    // With one account, the line reads as in the plugin of that host.
    const isHostNamed = setUpViews.length > 1;
    noAccount.hidden = setUpViews.length > 0;
    for (const view of hostViews) hostParts[view.host].accountLine.hidden = !setUpViews.includes(view);
    for (const view of setUpViews) showAccountLine(view, isHostNamed);
  }

  // A footer line: who is connected and when the keys last changed.
  function showAccountLine(view, isHostNamed) {
    const { token, name } = view;
    const { accountDot, accountStatus } = hostParts[view.host];
    accountDot.className = "account-dot";
    if (token.kind === "connected") {
      accountDot.classList.add("good");
      const updated =
        view.updatedMs === null ? "waiting for your PRs" : `updated ${timeOf(view.updatedMs)} · every ${intervalOf(view.pollIntervalMs)}`;
      accountStatus.textContent = isHostNamed ? `${name} · ${token.name} · ${updated}` : `${token.name} · ${updated}`;
    } else if (token.kind === "checking") {
      accountStatus.textContent = isHostNamed ? `Checking the ${name} token...` : "Checking the token...";
    } else {
      accountDot.classList.add("warning");
      accountStatus.textContent = token.kind === "refused" ? `${name} refused the token` : `${name} did not answer`;
    }
  }

  function showToken(view) {
    const { token, name } = view;
    const { tokenStatus, tokenSteps } = hostParts[view.host];
    tokenSteps.hidden = token.kind !== "noToken" && token.kind !== "refused";
    if (token.kind === "connected") {
      showHint(tokenStatus, token.email === null ? token.name : `${token.name} · ${token.email}`, "good");
    } else if (token.kind === "refused") {
      showHint(tokenStatus, token.message, "warning");
    } else if (token.kind === "unreachable") {
      showHint(tokenStatus, `${name} did not answer. The plugin tries again later.`, "warning");
    } else if (token.kind === "checking") {
      showHint(tokenStatus, "Checking...");
    } else {
      showHint(tokenStatus, "");
    }
  }

  function showSite(jira) {
    const host = jira.host ?? null;
    const { isTyped } = jira;
    // After a typed site, a cleared field means "find the site again", so the field closes.
    if (isTyped) isSiteFieldWanted = false;
    // Without a site to show, for example when Jira did not answer before the plugin found one, the user types it.
    const hasNoSite = jira.kind !== "waiting" && host === null;
    const isFieldShown = isTyped || isSiteFieldWanted || hasNoSite;
    siteField.hidden = !isFieldShown;
    siteLine.hidden = isFieldShown;
    siteText.textContent = jira.kind === "waiting" ? "Looking for your Jira site..." : `${host} · found`;
    siteChange.hidden = jira.kind === "waiting";
    if (jira.kind === "noSite") {
      showHint(siteHint, isTyped ? "This is not a Jira site. Check the address." : "The plugin found no Jira site. Type yours.", "warning");
    } else if (jira.kind === "unreachable") {
      showHint(siteHint, "Jira did not answer. The plugin tries again later.", "warning");
    } else if (isTyped) {
      showHint(siteHint, "Clear the field to let the plugin find the site.");
    } else {
      showHint(siteHint, "");
    }
  }

  function showJiraToken(view) {
    const { jira } = view;
    jiraHelp.hidden = jira.kind !== "site";
    if (jira.kind === "connected") {
      const projects = view.jiraProjectCount === null ? "" : ` · ${view.jiraProjectCount} projects`;
      const checked = view.jiraUpdatedMs === null ? "" : ` · checked ${timeOf(view.jiraUpdatedMs)}`;
      showHint(jiraStatus, `Done tick on${projects}${checked}`, "good");
    } else if (jira.kind === "refused") {
      showHint(jiraStatus, JIRA_REFUSALS[jira.reason], "warning");
    } else if (jira.kind === "site") {
      showHint(jiraStatus, "Tickets open in Jira without it. With it, a key shows a tick when its ticket is done.");
    } else if (jira.kind === "waiting") {
      showHint(jiraStatus, "Checking...");
    } else {
      showHint(jiraStatus, "");
    }
  }

  // The email field shows only when Jira refused the emails of the account, or when the user typed one.
  function showEmailField() {
    emailPart.hidden = !isJiraRefused && !isEmailTyped;
  }

  // The options of both hosts. Each host has a heading while both hosts have options.
  function showSources(hostViews) {
    const optionCount = hostViews.reduce((count, view) => count + view.sources.length, 0);
    const isHostNamed = hostViews.every((view) => view.sources.length > 0);
    sourcesPart.hidden = optionCount < 2;
    showKeysEmpty();
    for (const view of hostViews) {
      const { sourcesHeading, sources } = hostParts[view.host];
      sourcesHeading.hidden = !isHostNamed;
      showChips(sources, view.sources, (option) => {
        const chip = document.createElement("label");
        chip.className = "chip";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = option.isShown;
        input.addEventListener("change", () => {
          option.isShown = input.checked;
          shownChips.set(sources, JSON.stringify(view.sources));
          streamDeckClient.send("sendToPlugin", { event: "setSourceShown", host: view.host, id: option.id, isShown: input.checked });
        });
        chip.append(input, option.label);
        return chip;
      });
    }
  }

  // While no token works and none is being checked, the page opens on the Account tab, because a token is all that
  // the page needs then. A dot on the tab tells that there is no token yet, or about a problem of a token or of Jira.
  function showAccount(view) {
    const hostViews = view.hosts;
    const setUpHostCount = hostViews.filter(({ token }) => token.kind !== "noToken").length;
    const isConnected = hostViews.some(({ token }) => token.kind === "connected");
    const isChecking = hostViews.some(({ token }) => token.kind === "checking");
    const hasTokenProblem = hostViews.some(({ token }) => token.kind === "refused" || token.kind === "unreachable");
    isJiraRefused = view.jira.kind === "refused";
    if (!isConnected && !isChecking && !isTabChosen) selectTab("account");
    accountTab.classList.toggle("warning", setUpHostCount === 0 || hasTokenProblem || isJiraRefused);
    // The account choice of a key shows only while both accounts are set up.
    for (const part of accountChoices) part.hidden = setUpHostCount < hostViews.length;
    showFooter(hostViews);
    for (const hostView of hostViews) showToken(hostView);
    jiraPart.hidden = !isConnected;
    showSite(view.jira);
    showJiraToken(view);
    showEmailField();
    showSources(hostViews);
  }

  function showFollowHint() {
    followHint.hidden = slotAccount.value !== FOLLOW;
  }

  function showSettings(settings) {
    isEmailTyped = Boolean(settings?.jiraEmail?.trim());
    showEmailField();
    showRepoColors(settings?.repoColors ?? {});
  }

  // A repo shows as it does at the bottom of a PR key: its name in its colour. A click opens the colour picker.
  function showRepoColors(colors) {
    const repos = Object.keys(colors).sort((first, second) => first.localeCompare(second));
    colorsPart.hidden = repos.length === 0;
    showKeysEmpty();
    showChips(
      repoColors,
      repos.map((repo) => [repo, colors[repo]]),
      ([repo, color]) => {
        const chip = document.createElement("label");
        chip.className = "repo-chip";
        chip.style.color = color;
        const input = document.createElement("input");
        input.type = "color";
        input.value = color;
        input.addEventListener("change", () => {
          chip.style.color = input.value;
          streamDeckClient.send("sendToPlugin", { event: "setRepoColor", repo, color: input.value });
        });
        chip.append(input, repo);
        return chip;
      },
    );
  }

  // The tiles of a style picker, and the face of the guide card in the chosen style.
  function showStyle(list, value) {
    styles[list] = STYLES.some((style) => style.value === value) ? value : null;
    const chosen = styles[list] ?? defaultStyles[list];
    for (const tile of document.querySelectorAll(`[data-styles="${list}"] .style`)) {
      tile.setAttribute("aria-pressed", String(tile.dataset.style === chosen));
    }
    const face = faces[`${list}-${chosen}`];
    for (const image of document.querySelectorAll(`img[data-style-face="${list}"]`)) {
      if (face) image.src = face;
    }
  }

  function makeStylePicker(list) {
    const picker = document.querySelector(`[data-styles="${list}"]`);
    picker.replaceChildren(
      ...STYLES.map(({ value, label }) => {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "style";
        tile.dataset.style = value;
        const image = document.createElement("img");
        image.alt = "";
        image.dataset.styleTile = `${list}-${value}`;
        const name = document.createElement("span");
        name.textContent = label;
        tile.append(image, name);
        tile.addEventListener("click", () => {
          showStyle(list, value);
          const [, save] = styleSettings[list];
          save(value);
        });
        return tile;
      }),
    );
  }

  function showFaces(payload) {
    faces = payload.faces;
    Object.assign(defaultStyles, payload.defaultStyles);
    for (const image of document.querySelectorAll("img[data-guide-face]")) image.src = faces[image.dataset.guideFace] ?? "";
    for (const image of document.querySelectorAll("img[data-style-tile]")) image.src = faces[image.dataset.styleTile] ?? "";
    for (const list of LISTS) showStyle(list, styles[list]);
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      isTabChosen = true;
      selectTab(tab.dataset.tab);
    });
  }

  // sdpi-components sends "valuechange" for a click and for the saved value of the key.
  slotAccount.addEventListener("valuechange", showFollowHint);

  siteChange.addEventListener("click", () => {
    isSiteFieldWanted = true;
    siteField.hidden = false;
    siteLine.hidden = true;
    siteField.querySelector("sdpi-textfield")?.focus();
  });

  // The plugin holds the address of the token page of each host, so the plugin opens it.
  for (const button of document.querySelectorAll("[data-token-page]")) {
    button.addEventListener("click", () => streamDeckClient.send("sendToPlugin", { event: "openTokenPage", host: button.dataset.tokenPage }));
  }

  // A link would open inside the settings page, so Stream Deck opens it in the browser.
  for (const link of document.querySelectorAll("[data-doc], [data-url]")) {
    const url = link.dataset.url ?? DOCS_URL + link.dataset.doc;
    link.addEventListener("click", () => streamDeckClient.send("openUrl", { url }));
  }

  streamDeckClient.sendToPropertyInspector.subscribe((message) => {
    const payload = message.payload;
    if (payload?.event === "account") showAccount(payload);
    else if (payload?.event === "guideFaces") showFaces(payload);
    // No build line means that the running plugin is older than this page.
    else if (payload?.event === "build") build.textContent = "Build " + payload.label;
  });

  streamDeckClient.getGlobalSettings().then(showSettings);
  streamDeckClient.didReceiveGlobalSettings.subscribe((message) => showSettings(message.payload.settings));

  selectTab("key");
  void showPartsOfAction();
  for (const list of LISTS) {
    makeStylePicker(list);
    styleSettings[list][0]().then((value) => showStyle(list, value));
  }
  for (const event of ["getAccount", "getGuideFaces", "getBuild"]) streamDeckClient.send("sendToPlugin", { event });
}
