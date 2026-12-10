# PR Vitals for Stream Deck

Your open GitHub pull requests, live on your Stream Deck. Each key is one pull request, with its pipeline, its review
and its Jira ticket, so you can see what needs you without opening a browser tab.

<p align="center">
  <img src="docs/images/tour.svg" width="704" alt="A tour on one deck. My PRs opens the list of your open pull requests. A press on a key opens its pull request, and a second press opens its Jira ticket. Deploy opens the list of your approved pull requests.">
</p>

- **See what needs you.** Failed checks, conflicts, requested changes and pull requests that are ready to deploy each
  have their own look.
- **Press once** to open the pull request. Press again within 3 seconds to open its Jira ticket.
- **Nothing to arrange.** The keys fill themselves, newest pull request first.
- **Read-only.** The plugin never writes to GitHub or Jira.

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

## Install

You need Stream Deck 7.1 or later, on Windows 10 or later, or on macOS 13 or later. It has only been tested on
Windows so far. Profiles are included for the XL, the MK.2 and other 15-key decks, the Mini, the Neo and the Plus.

1. Download `com.nocture.prvitals.streamDeckPlugin` from the
   [latest release](https://github.com/Nocture/pr-vitals-streamdeck/releases/latest).
2. Double-click the file and accept.

To update, do the same with a newer file.

## Setup

1. Drag **My PRs** and **Deploy** from the **PR Vitals** category onto a page of your profile.
2. Click either key. Its settings ask for a GitHub token. Press **Open the token page**. GitHub opens with the right
   scopes ticked. Generate the token and paste it. The settings show your login at once.
3. Press **My PRs**. Stream Deck asks once to install the **PR Vitals** profile. Accept. Press **Back**, then do
   the same with **Deploy**.
4. Optional: drag **Review** onto your page too. Its first press installs **PR Review**.

If your organisation uses single sign-on, see [Tokens](docs/tokens.md). For the white tick on resolved Jira tickets,
add a Jira token. Tickets open in Jira without it, when the plugin finds your Jira site.

## Settings

Click a key to see its settings. The page has three tabs. **This key** shows what the key does and its options.
**All keys** holds the settings that every key shares. **Account** holds the tokens.

| Setting | Where | What it does |
| --- | --- | --- |
| **Style** | This key, on My PRs, Deploy and Review | Scoreboard, Signal or Ledger. Click a picture. |
| **GitHub token** | Account | Reads your pull requests. The line below it shows your login and email. |
| **Jira site** | Account | Found from your organisation names. Press **Change** to type it when the plugin does not find it. |
| **Jira token** | Account | Optional. Adds the white tick for resolved tickets. |
| **Jira email** | Account | Shows only when Jira takes none of your GitHub emails. Type the email of your Atlassian account. |
| **Show PRs from** | All keys | The organisations whose pull requests you want to see. Your own account starts unticked. |
| **Repo colours** | All keys | One colour per repository. Click a repo to pick its colour. |

## More

- [Tokens](docs/tokens.md): both tokens step by step, what each scope reads, and what the plugin finds by itself.
- [Troubleshooting](docs/troubleshooting.md): what a problem looks like on the keys, and where the log is.
- [How it works](docs/how-it-works.md): the exact rules for the key order, the counts and the Deploy list.
- [Development](docs/development.md): build, test and package.

## License

MIT. See [LICENSE](LICENSE). Third-party material has its own licenses: see
[THIRD-PARTY-NOTICES.txt](com.nocture.prvitals.sdPlugin/THIRD-PARTY-NOTICES.txt). The packaged plugin also has
`bin/THIRD-PARTY-NOTICES.txt`, for the packages inside `bin/plugin.js`.

PR Vitals is an independent project. It is not affiliated with or endorsed by GitHub, Elgato or Atlassian.
