# PR Vitals for Stream Deck

Your open pull requests from GitHub, Bitbucket Cloud or both, live on your Stream Deck. Each key is one pull request,
with its pipeline, its review and its Jira ticket, so you can see what needs you without opening a browser tab.

<p align="center">
  <img src="docs/images/tour.svg" width="704" alt="A tour on one deck. My PRs opens the list of your open pull requests. A press on a key opens its pull request, and a second press opens its Jira ticket. Deploy opens the list of your approved pull requests.">
</p>

- **See what needs you.** Failed checks, conflicts, requested changes and pull requests that are ready to deploy each
  have their own look.
- **Press once** to open the pull request. Press again within 3 seconds to open its Jira ticket.
- **Nothing to arrange.** The keys fill themselves, newest pull request first.
- **GitHub, Bitbucket or both.** Each key shows one account or all of them.
- **Read-only.** The plugin never writes to GitHub, Bitbucket or Jira.

## Reading a PR key

![The parts of a pull request key. The key goes from running checks to passed, approved and resolved. The label of the part that changes is amber.](docs/images/key-anatomy.svg)

The band at the top is the pipeline. The background is the review. A white tick means that the Jira ticket is resolved.

### All the faces

![The faces of a pull request key: pipeline, review and Jira](docs/images/states.svg)

A key can also report a problem, such as an expired token. [Troubleshooting](docs/troubleshooting.md) shows those
faces.

## Summary keys

**My PRs**, **Deploy** and **Review** sit on your own profile and count what needs attention. Press one and the deck
switches to its list. **Back** returns you to your profile.

**Deploy** lists your approved pull requests. The ones that are ready to deploy come first.

**Review** lists the pull requests that wait for your review, so you do not miss the email.

![My PRs, Deploy and Review in the three styles](docs/images/summary-styles.svg)

Each key comes in three styles. Pick one in the settings of the key.
[What each count means](docs/how-it-works.md#summary-keys).

## GitHub, Bitbucket or both

Add a token for one host or for both. With one account, there is nothing more to set.

With both, each summary key has its own **Account** on the **This key** tab: **All accounts**, **GitHub** or
**Bitbucket**. Drag the same key onto your page twice to give each account its own key. For example, one My PRs key
for each account, and one Deploy and one Review key for both.

![The example setup, built in a sketch of the Stream Deck window. My PRs goes onto the deck twice: one copy is set to GitHub and gets the GitHub mark, the other is set to Bitbucket and gets a blue cap. Deploy and Review stay on All accounts.](docs/images/account-setup.svg)

The band of a summary key shows the account that it counts: the GitHub mark, a blue cap for Bitbucket, or no cap
for both. A press opens the list for the account of the key. In a list of both hosts, a chip names the host of each
pull request. When one host has a problem, the keys keep the pull requests of the other host, and a notice names the
host. [The account of a key](docs/how-it-works.md#the-account-of-a-key) has every rule.

## Install

You need Stream Deck 7.1 or later, on Windows 10 or later, or on macOS 13 or later. It has only been tested on
Windows so far. Profiles are included for the XL, the MK.2 and other 15-key decks, the Mini, the Neo and the Plus.

1. Download `com.nocture.prvitals.streamDeckPlugin` from the
   [latest release](https://github.com/Nocture/pr-vitals-streamdeck/releases/latest).
2. Double-click the file and accept.

To update, or to move from an older plugin, see [Updating](#updating).

## Setup

1. Drag **My PRs** and **Deploy** from the **PR Vitals** category onto a page of your profile.
2. Click either key. Its settings ask for a token. Under **GitHub** or **Bitbucket**, press **Open the token page**,
   make a token and paste it. The settings show your name at once. To use both hosts, add the second token too.
3. Press **My PRs**. Stream Deck asks once to install the profile **PR Vitals - My PRs**. Accept. Press **Back**,
   then do the same with **Deploy**, which installs **PR Vitals - Deploy**.
4. Optional: drag **Review** onto your page too. Its first press installs **PR Vitals - Review**. Bitbucket has no
   single call for review requests, so for Bitbucket the key scans your repositories: every 5 minutes, or slower in a
   big workspace. [The review scan](docs/how-it-works.md#the-review-scan) has the details.

[Tokens](docs/tokens.md) has each token step by step, also for GitHub single sign-on. The plugin finds your Jira site
from your workspace and organisation names, so tickets open in Jira without more setup. For the white tick on
resolved tickets, add a Jira token.

## Settings

Click a key to see its settings. The page has three tabs. **This key** shows what the key does and its options.
**All keys** holds the settings that every key shares. **Account** holds the tokens.

| Setting | Where | What it does |
| --- | --- | --- |
| **Account** | This key, on summary keys and slots | All accounts, GitHub or Bitbucket. A slot also has **The key that opened this list**. Shows only when both tokens are set. |
| **Style** | This key, on My PRs, Deploy and Review | Scoreboard, Signal or Ledger. Click a picture. |
| **GitHub token** | Account | Reads your GitHub pull requests. The line below it shows your login and email. |
| **Bitbucket token** | Account | Reads your Bitbucket pull requests. The line below it shows your name and email. |
| **Jira site** | Account | Found from your workspace and organisation names. Press **Change** to type it when the plugin does not find it, or finds the wrong one. |
| **Jira token** | Account | Optional. Adds the white tick for resolved tickets. |
| **Jira email** | Account | Shows only when Jira takes none of the emails of your accounts. Type the email of your Atlassian account. |
| **Show PRs from** | All keys | Your GitHub organisations and Bitbucket workspaces. Untick one to hide its pull requests. Your own GitHub account starts unticked. Shows when there are two or more, or when the only one is unticked. |
| **Repo colours** | All keys | One colour per repository name. Click a repo to pick its colour. |

## Updating

To update PR Vitals, install a newer file in the same way. Your keys and settings stay.

### From GitHub PR Vitals

1. Install PR Vitals over GitHub PR Vitals: double-click the file. Your keys, your token, the repo colours, the
   styles and **Show PRs from** stay.
2. Press each summary key once. Stream Deck asks to install its new list profile. Accept.
3. Delete the three old list profiles from the profile menu of Stream Deck: **PR Vitals**, **PR Deploy** and
   **PR Review**. Stream Deck does not remove them by itself.

### From PR Vitals for Bitbucket

PR Vitals for Bitbucket is a separate plugin. Stream Deck cannot move its keys or its settings to PR Vitals.

1. Install PR Vitals.
2. Click a PR Vitals key, open the **Account** tab and paste your Bitbucket token under **Bitbucket**. See
   [The Bitbucket token](docs/tokens.md#the-bitbucket-token).
3. Drag the PR Vitals keys onto your pages again, where the old keys were. Pick your styles and repo colours again.
4. Uninstall PR Vitals for Bitbucket in the Stream Deck preferences, on the **Plugins** tab.
5. Delete its three profiles from the profile menu if they are still there: **BB PR Vitals**, **BB PR Deploy** and
   **BB PR Review**.

## More

- [Tokens](docs/tokens.md): each token step by step, what each scope reads, and what the plugin finds by itself.
- [Troubleshooting](docs/troubleshooting.md): what a problem looks like on the keys, and where the log is.
- [How it works](docs/how-it-works.md): the exact rules for the accounts, the key order, the counts and the Deploy
  list, and where GitHub and Bitbucket differ.
- [Development](docs/development.md): build, test and package.

## License

MIT. See [LICENSE](LICENSE). Third-party material has its own licenses: see
[THIRD-PARTY-NOTICES.txt](com.nocture.prvitals.sdPlugin/THIRD-PARTY-NOTICES.txt). The packaged plugin also has
`bin/THIRD-PARTY-NOTICES.txt`, for the packages inside `bin/plugin.js`.

PR Vitals is an independent project. It is not affiliated with or endorsed by GitHub, Atlassian or Elgato. Bitbucket
and Jira are trademarks of Atlassian.
