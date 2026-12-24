# CLAUDE.md

This file provides guidance to Claude Code when working with code in this repository.

## What this is

PR Vitals is a Stream Deck plugin (Elgato SDK 3, TypeScript, Node 24) that shows the user's open pull requests on
keys, from GitHub, from Bitbucket Cloud or from both. A key shows the pipeline, the review state and the Jira ticket.
The plugin is read-only: it never writes to GitHub, Bitbucket or Jira.

- `README.md` sells the plugin to a new user: what it is, how to read a key, install, setup and the settings. Keep
  it short.
- `docs/how-it-works.md` holds every rule. `docs/tokens.md` holds the token steps. `docs/troubleshooting.md` holds
  every problem face and the log paths. `docs/development.md` holds the commands, for people. Each fact has one
  home, and the other files link to it. Keep these files in step with the behaviour.
- `docs/testing/deck-test.md` is the manual test on a real deck. The unit tests do not show what a deck does.

## Commands

The default Node of the shell may not be Node 24. The `make` targets select the version of `.nvmrc`. For a command
without a make target, source `scripts/use-node.sh` first.

- `make test`: all tests (Vitest).
- `make check`: type check, tests, build and `streamdeck validate`. Run it before a commit.
- `main` takes changes only through a pull request. `.github/workflows/check.yml` runs `npm run check` on each
  pull request and on each push to `main`. Then it runs `npm run profiles` and `npm run readme-images`, and fails
  when a file changes. So commit the files that they write.
- A tag `v*` runs `.github/workflows/release.yml`. It runs the checks, packs the plugin, attests the file and
  makes a draft release. The tag must match the `Version` of the manifest. `docs/development.md` has the steps.
- One test file: `bash -c "source scripts/use-node.sh && npx vitest run src/prs/slots.test.ts"`.
  Add `-t "<test name>"` for one test.
- `make deploy`: WSL only. Runs the checks, copies the plugin folder into Stream Deck on Windows and restarts the
  Stream Deck app. The stop is forced, so text that is being typed in the Stream Deck window is lost.
- `make package`: runs the checks and writes `dist/com.nocture.prvitals.streamDeckPlugin`.
- `npm run readme-images`: draws `docs/images/*.svg` with the face code. Run it after a change to a face.
- `npm run profiles`: writes the bundled profiles from `src/profiles.ts`. Run it after a change to a layout or to
  the `Version` of the manifest.
- `node scripts/make-text-widths.mjs <Arial Bold font file>`: writes `src/face/text-widths.ts`. Never edit that
  file by hand.

There is no linter and no formatter. Follow the style of the file that you change.

The plugin writes a log in the `logs` folder of its installed plugin folder. `docs/troubleshooting.md` gives the
path on Windows and on macOS.

## Architecture

`src/plugin.ts` makes one `PrStatus` and registers the seven actions with it. Rollup bundles everything into
`com.nocture.prvitals.sdPlugin/bin/plugin.js` (git-ignored).

### Layers

- `src/github/`, `src/bitbucket/`, `src/jira/client.ts`: HTTP calls with `fetch`, the parsers and the error classes.
  The parser of each host makes the same `PullRequest`, with its `host`. No SDK import in `github/` or `bitbucket/`.
- `src/hosts/`: one `HostSource` per host (`GitHubHost`, `BitbucketHost`). A host owns its poller, its
  `DefaultBranches` and its token pages. `PrSnapshot` and `ReviewSnapshot` are in `host-source.ts`. The Bitbucket
  host also owns a `ReviewScanner`, which finds the review requests with a `CallBucket`. The GitHub poller passes each
  search through a `HiddenBuilds`, which makes a green pull request running while a build has no result
  (`openBuilds` in `src/github/open-builds.ts`).
- `src/prs/`: the rules over a `PullRequest`. `derive.ts` gives the pipeline, the review state and the ticket.
  `deploy.ts` gives the Deploy list. `slots.ts` gives the content of each slot. `summary.ts` gives the counts.
  `list-state.ts` makes the `HostList` of a host and merges them with `mergeLists` into a `ListState`.
- `src/face/`: pure functions that return the SVG text of a 144 px key. No SDK import, so
  `scripts/make-readme-images.ts` can use them. `fit-text.ts` measures text with the Arial Bold table in
  `text-widths.ts`, because there is no DOM.
- `src/actions/`: the SDK actions. Each one implements `StatusView` (`shownChoices`, `isAnimating`, `redraw`).
- `src/account.ts`: `Account` checks one token for each host and finds what the user would otherwise type: the
  name, the email, the Jira site and the Jira projects. It checks nothing before `activate()`. `identity.ts` of each
  host gives it the user, the organisations or workspaces, and the emails of the token.
- `src/pr-status.ts`: the hub. It owns the `SettingsStore`, the `Account`, the two hosts, the `JiraStatuses`, one
  `FailureClock` for each host and the `FrameTimer`. Every change ends in `redrawAll()`.
- `com.nocture.prvitals.sdPlugin/ui/`: the settings page. Plain JavaScript with sdpi-components. Rollup does not
  bundle it and the tests do not cover it. Every action opens the same page, with three tabs: This key, All keys
  and Account. `settings.js` shows the parts of This key whose `data-for` names the action.

### Data flow

1. `SettingsStore` loads the global settings. `PrStatus.settingsChanged()` gives each host its token and its
   source choices, and gives the `Account` the tokens and the typed Jira site and email. The first visible key, or
   an open settings page, activates the `Account`. Its Jira access goes to `JiraStatuses` in `accountChanged()`.
2. Each host polls on its own, and only while a visible key shows it: the `shownChoices()` of the views. The one
   exception is the token check, which the first visible key that shows data runs for each set-up host. GitHub asks
   with one GraphQL search every 60 s. Bitbucket makes one list call for each workspace, and polls less often when
   that costs more than its call budget per hour. While a Review key or slot shows a host, the host also reads the
   review requests into its `ReviewSnapshot`. A Back key does not count. A `PrSnapshot` is `noToken`,
   `tokenProblem`, `waiting` or `ready`. A `waiting` or `ready` snapshot can carry an `issue`: `offline` or
   `rateLimited`. The Bitbucket review scan has its own limit: 40 calls at once, then 200 per hour, and a scan at
   most every 5 minutes.
3. `PrStatus.snapshotChanged()` runs when either host changes. It keeps the last ready My PRs of each host, updates
   the failure clock of each ready host, the repo colours, the default branches (once per repo), the Jira projects
   (`Account.refreshProjects`) and the Jira statuses. Then it redraws every view and sends the account view to an
   open settings page. One host's problem never stops the other host.
4. `PrStatus.listState(list, choice)` makes a `HostList` for each host of the key's account choice and merges them
   with `mergeLists`. A host with a token problem or an old list gives a notice, and the other host's pull requests
   stay. Each action switches on the `ListState` and picks a face. `KeyPainter` sends an image only when it changed.

### Facts that need more than one file to see

- A summary key and a slot key have one setting, `account` (`KeySettings`, read with `keyAccountOf`): a host, `all`
  or, for a slot, `follow`. The settings page writes it. The bundled profiles set `{"account":"follow"}` in every
  slot. A missing or unknown value means `all`.
- A slot key takes its pull request from its position. `SlotAction` makes one group for each account that its
  visible keys show. A follow key counts with the account that it shows now, and a key for all accounts with one
  set-up host counts with that host (`capFor`). Each group sorts its keys by device, row and column, and fills
  them from the start of the list of its account. A key in a multi-action takes no slot.
- A summary key draws its own `account`. A press saves that choice in `openedAccounts` (by device and list) with
  `PrStatus.rememberOpened`. A follow key reads the saved choice with `accountFor`. The Back key adds the host to its
  label only when the follow keys on its deck show one host and both accounts are set up. Only the plugin writes
  `openedAccounts`.
- All settings are global (`GlobalSettings` in `src/settings.ts`). The settings page writes most fields itself.
  The plugin alone writes `repoColors`, `ownerChoices` (GitHub), `workspaceChoices` (Bitbucket) and
  `openedAccounts`, and `SettingsStore` puts them back when another write drops them. The tokens are `githubToken`
  and `bitbucketToken`.
- The settings page and the plugin talk with the messages of `PropertyInspectorRequest` and `AccountView` in
  `src/property-inspector.ts`. `AccountView.hosts` has one entry for each host. `ui/settings.js` holds the
  other end, so change both together. The page saves the styles with `useGlobalSettings`, which merges one field
  into the settings that sdpi-components holds.
- `setUpHosts()` gives the hosts with a token. `hostNameOf(host, choice)` names a host only on a mixed key (all
  accounts, both set up) or for a host that is not set up. A key of one set-up host looks as in that host's plugin.
  Only a mixed key has the host chip on its pull requests (`hostChip` of `PrKeyView`). `capFor` and `listUrls` take
  the hosts of a key's choice. A pull request has a `host`. `owner` is the GitHub owner or the Bitbucket workspace.
- A ticket counts only when its project is known: from Jira's project list with a Jira token, or else from the
  branch names (`branchProjects`).
- `FrameTimer` ticks every 500 ms, and only while a view is animating. A face gets the frame number as an argument.
- The action UUIDs and the device types in `src/profiles.ts` must match `manifest.json`. That file imports only
  SDK types, because `scripts/make-profiles.ts` loads it without the SDK.
- Stream Deck installs a bundled profile once and never replaces it. A changed profile needs a new file name: a changed
  layout or a changed slot setting. The list profiles are "PR Vitals - My PRs", "PR Vitals - Deploy" and
  "PR Vitals - Review" (`LIST_NAMES` in `src/profiles.ts`).
- `manifest.json` has no final newline. `streamdeck pack` writes that form, so a newline makes `make package`
  change the tree.
- Rollup replaces the placeholder in `src/build.ts` with the git description and the build time.
- Rollup writes `bin/THIRD-PARTY-NOTICES.txt`: the license of each package that has code in `plugin.js`. The build
  fails when such a package has no license file.
- `com.nocture.prvitals.sdPlugin/THIRD-PARTY-NOTICES.txt` is written by hand. It holds the notices of the material
  that is not an npm package: the GitHub mark of `src/face/github-mark.ts`, and `ui/sdpi-components.js` with Lit.
  Change it when one of them changes.
- Never log a token, a settings object or a full response.

## Tests

- A test file sits next to its source file, as `*.test.ts`.
- Vitest and vite-node read `vite.config.mjs`. It lowers the `@action` decorators, which Vite 8 leaves in the code.
- `src/test-setup.ts` runs before each test file. It replaces the real `fetch` with one that never answers, so a test
  that needs an answer must stub `fetch`.
- A test that reaches the SDK mocks it with
  `vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock)`.
- `src/test-support.ts` has the mock, the `stage` (the keys on screen and the global settings), `createKey`, the
  fixtures `prNode` and `pullRequest`, `githubFetch`, and `svgTexts` to read the text of a face. `githubFetch` also
  answers the emails, and the `tenant_info` of the Jira sites in its `jiraSites` option.
- `src/bitbucket/test-support.ts` has `bitbucketPullRequest`, the page builders and `bitbucketFetch`, a fake
  Bitbucket. `bitbucketFetch` answers the user, the workspaces, the emails, and the builds and merge state of each
  listed pull request. `hostsFetch(github, bitbucket)` sends each address to the right fake, for a test of both
  hosts.
