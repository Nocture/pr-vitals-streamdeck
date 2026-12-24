# How it works

The exact rules of the plugin. Where GitHub and Bitbucket differ, the section says so. Back to the
[README](../README.md).

## The seven keys

![Two summary keys on your own profile. Deploy opens your approved pull requests. My PRs opens all your open pull requests.](images/overview.svg)

You find the keys in the **PR Vitals** category of the action list.

| Key | What it shows | Press |
| --- | --- | --- |
| **PR slot** | One of your open pull requests | Opens the pull request on its host |
| **Deploy slot** | One of your approved pull requests | Opens the pull request on its host |
| **Review slot** | One of the pull requests that [wait for your review](#the-review-key) | Opens the pull request on its host |
| **My PRs** | Counts of your open pull requests | Switches the deck to the profile **PR Vitals - My PRs** |
| **Deploy** | Counts of your approved pull requests | Switches the deck to the profile **PR Vitals - Deploy** |
| **Review** | Counts of the pull requests that [wait for your review](#the-review-key) | Switches the deck to the profile **PR Vitals - Review** |
| **Back** | "Back", and the list that the deck shows | Returns to the profile that you came from |

- Each summary key and each slot key has one setting of its own: its [account](#the-account-of-a-key). The style of
  a summary key is shared by all the summary keys of its kind.
- The plugin comes with three list profiles. Each one has a Back key at the top left and the slots of its list on
  the other keys. On a Plus, the dials do nothing. [Lists that follow the key](#lists-that-follow-the-key) tells
  which account the slots show.
- You can also put PR slot, Deploy slot and Review slot keys on your own pages.

## The account of a key

An account is your login on one host: GitHub or Bitbucket. A token gives it. An account is set up when its token
field on the **Account** tab is not empty, also when the token does not work.

- On the **This key** tab, a summary key and a slot key have the setting **Account**: **All accounts**, **GitHub** or
  **Bitbucket**. A slot key has a fourth choice: **The key that opened this list**.
- **Account** shows only while both accounts are set up.
- **All accounts** counts each account that is set up. A key without a choice counts all accounts. So after an
  update, every key counts all accounts.
- A key that is set to an account without a token shows "Add GitHub token" or "Add Bitbucket token". A press opens
  the token page of that host.
- With one account, a key looks and works as in a plugin for that host alone. The
  [host marks](#the-host-marks) show which host it is.

## Lists that follow the key

- The slots of the three list profiles are set to **The key that opened this list**. They follow the summary key.
- A press on a summary key first saves the account of that key, for that deck and that list. Then the deck switches
  to the list profile, and its slots show the saved account. A press on a token face opens the token page instead.
- The saved account stays when Stream Deck or the computer restarts.
- You can also open a list profile by hand, from the profile menu of Stream Deck. Its slots then show the account
  that the last press of a summary key saved on that deck for that list. Before the first press, they show all
  accounts.
- A slot that you drag onto a page shows all accounts. Set it to **The key that opened this list** to make it
  follow too.
- Stream Deck installs each list profile once, after it asks you, on the first press of its summary key. It never
  replaces an installed profile.
- Some decks have no list profile. See [Troubleshooting](troubleshooting.md#a-press-on-a-summary-key-does-nothing).

## The order of the keys

- The slots are ordered by row, then by column. With slots on more than one deck, the order goes deck by deck.
- The newest created pull request goes to the first slot. The next one goes to the slot on its right, and so on,
  row by row.
- A list of all accounts puts the pull requests of both hosts in one order, newest created first. The Deploy list
  has [its own order](#the-deploy-list).
- If there are more pull requests than slots, the last key counts the rest. Press it to open the list on the host.
  On GitHub, a PR slot opens your open pull requests, a Deploy slot your approved pull requests, and a Review slot
  your review requests. On Bitbucket, each slot opens your dashboard. For all accounts, the press opens one page for
  each account.
- The plugin reads your newest 100 pull requests from GitHub and the newest 50 from Bitbucket. On PR slots, the last
  key counts the others too. The summary keys, the Deploy slots and the Review slots count only the pull requests
  that the plugin read.
- Free slots show "No PR".
- A slot key does not work inside a multi-action.

### How slots share a list

- The slot keys of one kind form one group for each account that they show. A key set to **The key that opened this
  list** counts with the account that it shows now. With one account set up, **All accounts** and that account are
  one group.
- Each group has its own order and its own list. It fills its keys from the first pull request of that list. Its last
  key counts the pull requests that do not fit.
- A group can span more than one deck.
- For example, the PR slots set to GitHub fill from your newest GitHub pull request. The PR slots set to Bitbucket,
  on the same page, fill from your newest Bitbucket pull request.

## The band

- A failed pipeline pulses red for 5 minutes after it turns red. Then the red stays still.
- A draft has no band. A dot before the ticket has the colour of the pipeline. Without checks, the dot is a grey
  ring.

## The pipeline

The band shows the pipeline of the last commit. Each host reports it in its own way.

On GitHub, the band shows the state that GitHub gives for all the checks and statuses of the commit.

- A failed check, or an error, makes the pipeline failed.
- A check that runs, or one that GitHub expects but that has not started, makes it running.
- Without a check, the pull request has no checks.
- The amber share counts the checks that finished: passed, neutral or skipped.
- A [hidden build](#hidden-builds) makes a green pull request running.

On Bitbucket, the band shows the builds that Bitbucket lists on the pull request.

- One failed or stopped build makes the pipeline failed.
- Otherwise, the pipeline passed when every build passed.
- Otherwise, it is running.
- Without a build, the pull request has no checks.

Bitbucket Pipelines reports one build for a whole pipeline. So the amber share is often empty until the pipeline
ends.

### Hidden builds

Some CIs, such as Jenkins, write commit statuses on GitHub. GitHub keeps only the last value of each status name. When
two jobs write the same name, the result of the fast job hides the slow job, and GitHub says that everything passed.

GitHub also keeps the history of the statuses. So the plugin looks there for a build that has no result yet:

- A build is a status name with its link. A pending status opens it, and a result closes it.
- A result also closes each build of that name that wrote nothing since the build of the result started. A result with
  a link that no open build has closes them all. So a CI that changes its link on the way does not leave a build open.
- An open build makes the pipeline running, and it counts as one more check that has not finished.
- A build that wrote nothing for 6 hours does not count.

The plugin does not see the wait between two stages when the CI writes a status for each stage and none for the whole
build. GitHub Actions does not write commit statuses, so this part does not apply to it. GitHub itself still says that
everything passed, so its merge button can be ready before the build ends.

## The ticket

- The band shows the Jira ticket from the start of the title, such as `ABC-123 Avatar` or `[ABC-123] Avatar`.
  Without one there, it takes the ticket from the branch name: at its start, or after a folder such as `feature/`.
- With a Jira token, only the projects of Jira's project list count as tickets, so "UTF-8" in a title is not one.
  Without a Jira token, a project counts when one of your branch names has an upper-case ticket of it in one of
  these places, such as `ABC-123-avatar` or `feature/ABC-123-avatar`. [Tokens](tokens.md#what-the-plugin-finds-by-itself) has the details.
- A pull request without a ticket shows its number, such as `#4521`, and has no tick.
- The white tick means that the Jira status of the ticket is in the "Done" category.

## The bottom line

The bottom line shows the name of the repository, in its colour. A problem or a notice takes its place:

- "changes asked": a reviewer asked for changes.
- "behind main": the pull request is approved, but behind its base branch. The name of the base branch comes
  after "behind". On Bitbucket, this shows only for a repository that has the merge check for commits behind the
  destination branch.
- "conflicts": the pull request cannot merge into its base. This shows before the approval too, but not on a
  draft. On Bitbucket, a pull request that is behind and has conflicts shows conflicts.
- "offline 4m" or "paused to 14:05": the data of its host is old. See [Troubleshooting](troubleshooting.md). This
  notice comes from the updates of My PRs, also on a Review slot. When only the GitHub review search or the
  Bitbucket review scan is offline, paused or old, the notice shows on the Review summary key and on an empty Review
  list, but not on the Review slots that hold pull requests.

The words "conflicts" and "behind main" flash, so that you can see which pull requests need action. The flash
never stops.

In a list of both hosts, a chip at the right end of the bottom line names the host. See
[The host marks](#the-host-marks).

## The second press

A press opens the pull request. Then the key turns Jira blue for 3 seconds. It says "Press again to open JIRA" and
counts down: "3s", "2s", "1s". A second press in that time opens the Jira ticket. After that, the key shows the
pull request again.

Without a ticket, the key is grey and says "No JIRA ticket". When the plugin found no Jira site and you typed none,
the key is grey and says "Set the JIRA site". In these two cases, the second press opens nothing.

## Summary keys

![My PRs, Deploy and Review in the three styles, in ten states](images/summary-states.svg)

- **Signal**: the whole key takes the colour of the first problem, and the big number counts it. Chips at the
  bottom count the other problems. Without a problem, My PRs is grey and says "all green". With only drafts, it
  is black and says "drafts only". Deploy is green while a pull request is ready. Then the big number counts the
  ready pull requests, and the chips count every problem. Review is blue while a pull request waits for you. Then
  the big number counts them, and the chips count the failing and running ones. With none, it is grey and says
  "0 to review".
- **Scoreboard**: four tiles. My PRs shows the total, failing, conflicts and running. Deploy shows ready,
  conflicts, behind, and failing or running. Review shows to review, failing, running and passed. A tile with 0 is
  dark. The total is always lit, and the to review tile is blue while a pull request waits.
- **Ledger**: up to three rows, one count per row. My PRs lists its problems. Without a problem, it lists passed,
  no checks and drafts. Deploy lists ready first, then its problems. With more than three, the last row says
  "N other".

What the counts mean:

- A key counts the pull requests of each account that its [account](#the-account-of-a-key) setting shows. A key for
  all accounts adds the counts of both hosts.
- **My PRs** counts every open pull request in its total, drafts included. Signal and Ledger show the total in the
  band. Scoreboard shows it in the first tile.
- Failing, running, passed and no checks count only the pull requests that are not drafts.
- Conflicts counts the pull requests that are not drafts and cannot merge into their base.
- A draft never counts as a problem.
- **Deploy** counts the pull requests of the [Deploy list](#the-deploy-list). Signal and Ledger show their number
  in the band. Each one counts once, in the first group that fits: conflicts, failing, behind, running, ready, no
  checks.
- In Signal and Ledger, when nothing is approved, Deploy says "0 approved".
- **Review** counts the pull requests that [wait for your review](#the-review-key). Signal and Ledger show their
  number. Failing, running, passed and no checks split them by pipeline. In Ledger, the rows are those four.

The problems, most urgent first:

- My PRs: failing, conflicts, running.
- Deploy: failing, conflicts, behind, running, no checks.
- Review: failing, running. They are the author's problems, so they show only in the chips.

In Signal and Scoreboard, the band at the top shows the worst pipeline of the counted pull requests. In Ledger, the
band is grey. Failing blinks red for as long as a counted pull request fails. Running is amber with moving stripes.
The amber part shows how far the checks are.

The signs are the same in every style: × failing, a triangle with "!" for conflicts, a ring for running, a tick
for passed or ready, a dash for no checks, a down arrow for behind, and a pull request sign for totals and drafts.

## The Deploy list

![The profile PR Vitals - Deploy, with approved pull requests and with none](images/deploy-keys.svg)

The Deploy list holds your open pull requests that are approved and that merge into the default branch of their
repository.

- **Approved** has a different meaning on each host:
  - On GitHub, GitHub's review decision is "approved".
  - On Bitbucket, no reviewer asks for changes, at least one reviewer approved, and every approval check of the
    repository passed. A repository that asks for two approvals needs two. When Bitbucket does not answer the merge
    checks, one approval is enough, and conflicts and "behind" do not show.
- On both hosts, the list includes approved pull requests that are behind their base or that have conflicts.
- **Ready** means approved, up to date, without conflicts, and with a passed pipeline. Only a ready pull request
  has the green background. The Jira status does not count, because the ticket usually moves on after the merge.
- Ready pull requests come first. The others follow. In each group, the newest created pull request comes first. A
  list of all accounts mixes both hosts in this order.
- Stacked pull requests are left out. Their base is another feature branch, so their merge deploys nothing.
- The plugin reads the default branch of a repository once, over the API of its host. When the plugin cannot read
  it, `main` and `master` count as default branches. The plugin tries again after an hour.
- With no approved pull request, the first Deploy slot says "Nothing approved yet". Press it to open your approved
  pull requests on GitHub, or your dashboard on Bitbucket. For all accounts, it opens one page for each account.
  While the data of a key for one account is old, for example offline, the key says "No data" instead.
- The rules for "ready" and for stacked pull requests are fixed. They are not settings.

## The Review key

A pull request waits for your review when all of this is true. The rules differ per host.

On GitHub:

- It is open, and it is not a draft. Its repository is not archived.
- Someone asked you for a review directly. A request to a team that you belong to does not count, because it can
  stay after a teammate reviewed.
- You did not review it since the request. GitHub removes your request when you review, and adds it back when the
  author asks again.

On Bitbucket:

- It is open, and it is not a draft.
- You are one of its reviewers.
- You did not approve it, and you did not ask for changes.

When a Bitbucket repository clears the approvals after a push, the pull request comes back on the key. After you ask
for changes, it stays off the key until your state is cleared.

On both hosts, the pipeline does not matter: a failing pull request waits for you too. **Show PRs from** applies to
the Review key too.

A press switches the deck to the profile **PR Vitals - Review**. Its Review slots show the waiting pull requests,
newest first. With none, the first Review slot says "Nothing to review". Press it, or the last key when more pull
requests wait than fit, to open the list on the host. On GitHub, that is
[your review requests](https://github.com/pulls/review-requested), a page that also lists the requests to your
teams. On Bitbucket, it is your dashboard. For all accounts, the press opens one page for each account. While the
data of a key for one account is old, for example offline, the key says "No data" instead.

### The review scan

Bitbucket has no call that lists these pull requests across a workspace. So the plugin asks each repository of the
workspaces of **Show PRs from**. GitHub needs no scan: one search finds your review requests.

- One scan costs one call per 100 repositories for the list, one call per repository, and one call per waiting pull
  request for its builds.
- A scan starts at most every 5 minutes, and only while a Review key or a Review slot that shows Bitbucket is on
  screen. A key that comes back within 5 minutes, for example after a profile switch, shows the last count.
- The scan has its own budget: at most 40 calls at once, then 200 calls per hour. So no hour has more than 240 review
  calls, and a big workspace scans slowly:

  | Repositories | A scan every |
  | --- | --- |
  | 10 | 5 minutes |
  | 30 | 10 minutes |
  | 50 | 16 minutes |
  | 100 | 32 minutes |

- The key changes only when a scan is complete. A scan fails when one of its calls fails. One failed scan keeps the
  last count as it is. The key shows "offline" after two failed scans in a row. One failed scan is enough when the
  count is old already (see the next point), or when the key has no count yet. A repository that is gone since the
  list is left out.
- When no scan renewed the count for twice the usual interval, for example after the computer slept, the key dims
  the last count and says how old it is, such as "8h old", until the next scan is complete.
- When Bitbucket asks the plugin to wait, the scan stops until then, and the key shows the time, such as
  "until 14:05".
- A new scan starts at once after the computer wakes up, after a new token, and after a change of **Show PRs from**.

## The host marks

![Summary keys: My PRs on GitHub has the GitHub mark, My PRs on Bitbucket has a blue cap, and Deploy for all accounts has no cap. A list of all accounts: a GitHub pull request has a GH chip, a Bitbucket pull request has a BB chip, and the last key says that the Bitbucket token expired.](images/accounts.svg)

- A summary key that counts one host has a cap at the right end of its band: the GitHub mark, or a blue cap for
  Bitbucket. It counts one host when it is set to one account, or when only one account is set up. A key that counts
  both hosts has no cap.
- A pull request key has a chip at the right end of its bottom line only in a list of both hosts: "GH" for GitHub,
  "BB" for Bitbucket. That is a list of all accounts while both accounts are set up.
- The last key of a group says "on GitHub" or "on Bitbucket" under its count when the group shows one host.
- The Back key names the list that the deck shows, such as "deploy". It adds the host, such as
  "deploy · Bitbucket", when the slots of the list follow a key for one host and both accounts are set up.
- A token face or a notice names the host only on a key for all accounts while both accounts are set up, or for an
  account that is not set up. So a key for one account reads as in a plugin for that host alone.
- Bitbucket has a colour and no logo.

## One host has a problem, or has not answered yet

A problem on one host never stops the keys of the other host.

A key that shows one account works as a plugin for that host alone: the loading face, the token faces, the offline
notice and the pause notice. [Troubleshooting](troubleshooting.md) shows them.

A key for all accounts, while both accounts are set up, never waits for a slow host. It shows the pull requests of
each host that has data, and a notice for the other host. So the first Bitbucket review scan, which can take many
minutes, does not hide your GitHub review requests. The count changes when the second host answers.

The notice names the host, such as "Bitbucket", above the state:

| State | The notice says | When |
| --- | --- | --- |
| Loading | "loading" | The host has not answered yet, after a start or a new token |
| Token problem | "token expired", "token no access", or on GitHub "token needs SSO" | The host refused the token. See [Troubleshooting](troubleshooting.md) |
| Offline, no data | "offline" | The host failed before its first answer, as [When it updates](#when-it-updates) and [The review scan](#the-review-scan) tell |
| Offline, old data | "offline 4m" | Two updates of the host failed in a row. The time is the age of the data |
| Rate limit | "paused to 14:05" on a slot, or a pause sign and "until 14:05" on a summary key | The host asks the plugin to wait until that time |
| Old review scan | "8h old" | Bitbucket only: the count of the last review scan is old. See [The review scan](#the-review-scan) |

Where the notice shows:

- A summary key shows the notice in a strip at the bottom. The face dims when each of its hosts has a notice, so
  that none of its counts is fresh.
- A slot group shows the notice of a host without data on its last key. When the pull requests do not fit, the count
  takes the key before the notice. A token notice says "press to fix".
  [Troubleshooting](troubleshooting.md#a-key-for-all-accounts-shows-a-notice) tells what to do.
- A host with old data keeps its pull requests on the keys. Their bottom line shows the notice of the host, as for
  one account: see [The bottom line](#the-bottom-line). The chip names the host.
- An empty Deploy or Review list with a notice shows the empty-list face first, such as "Nothing approved yet", and
  the notice on the last key. My PRs has no empty-list face: its slots show "No PR", and only a host without data
  gives a notice key.
- A key shows one notice. A host without data comes before a host with old data. With the same kind, GitHub comes
  first.

While no set-up host has data, the key shows what a key for one account shows, for the host with the worst state: a
token problem first, then an offline or paused host, then a loading host. With the same state on both hosts, GitHub
comes first. A token face then names its host, such as "GitHub" and "token expired".

## When it updates

- Each host updates on its own, with its own interval, retries and budget.
- The plugin asks a host only while a key that shows that host is on screen. A key for all accounts shows each
  account that is set up. A Back key alone does not count.
- The GitHub review search and the Bitbucket review scan run only while a Review key or a Review slot that shows
  that host is on screen.
- The token check is the exception: it does not wait for a key of its host.
  [What the plugin finds by itself](tokens.md#what-the-plugin-finds-by-itself) tells when it runs.
- A host is asked at once when the first key that shows it appears, after the computer wakes up, and when you change
  its token or **Show PRs from**.

### GitHub

- The plugin asks GitHub every 60 seconds. Each update is one GraphQL query. While a Review key or a Review slot
  shows GitHub, each update also searches your review requests, with a second query.
- Each update also reads the status history of each green pull request with commit statuses, with one call each, to
  find a [hidden build](#hidden-builds). An answer without a change does not count in GitHub's rate limit. When GitHub
  does not answer, the last known answer counts. When GitHub refuses the call, the plugin asks again after an hour.
- When GitHub fails on its side, the plugin asks again at once, one time. Such a failure is an HTTP 5xx answer, an
  empty answer, or the GraphQL error "Something went wrong while executing your query". GitHub gives them when a
  search runs out of time, and the next call usually works.
- The keys say "offline" only after two failed updates in a row. One failed update keeps the keys as they are,
  because GitHub often fails one slow search and answers the next one. When the data is 2 minutes old already, for
  example after a sleep, one failed update is enough.
- When GitHub's rate limit stops the plugin, it waits until the time that GitHub gives.

### Bitbucket

- The plugin asks Bitbucket every 60 seconds. One update is one call per shown workspace, plus one call per pull
  request for its builds.
- When Bitbucket fails on its side, with an HTTP 5xx answer, the plugin makes that call again at once, one time.
  The next call usually works. The second call counts in the budgets below.
- The keys say "offline" only after two failed updates in a row. One failed update keeps the keys as they are,
  because the next update usually works. When the data is two update intervals old already, for example after a
  sleep, one failed update is enough.
- It asks for the merge checks of a pull request only when the pull request changed: a push, a change of the
  destination branch, an approval or a change request. After 30 minutes it asks again anyway. It never asks them for
  a draft.
- Bitbucket allows 1,000 calls per hour for all your tools. The plugin plans for 600 for your pull requests, and at
  most 240 more for the [review scan](#the-review-scan). It counts every call of the last update, the merge checks
  included. With more than 10 calls, the next update comes after 2 minutes, with more than 20 after 3 minutes, and
  so on. So the first update after a start, or after a push to a busy base branch, can make the next one wait
  longer. The footer of the settings shows the interval.
- When Bitbucket's rate limit stops the plugin, it waits for the time in Bitbucket's `Retry-After` header. Without
  that header, it waits 10 minutes.

### Jira and the token checks

- The plugin asks Jira every 5 minutes, with one call for all the tickets on the keys. A ticket that is new on the
  keys is asked for sooner.
- It checks a token at once when you change it. It checks a site or an email that you type 1 second after your last
  change.
- When a host or Jira did not answer that check, the plugin checks again with the next update, then after 1, 2, 4, 8
  and 16 minutes, and then every 30 minutes.
- When Jira refuses the Jira token on a later call, for example because it expired, the plugin stops asking Jira
  until you change a setting on the **Account** tab.
