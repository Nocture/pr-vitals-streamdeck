# Troubleshooting

A slot key that reports a problem looks like one of these. Back to the [README](../README.md).

![The faces for connection problems and token problems](images/problems.svg)

The picture shows a key for one account. A key for all accounts, while both accounts are set up, names the host
above the problem, for example "GitHub" and "token expired". See
[A key for all accounts shows a notice](#a-key-for-all-accounts-shows-a-notice).

| What you see | Host | Why | What to do |
| --- | --- | --- | --- |
| "Add a token" | Both | No account is set up: both token fields are empty | Press the key. It opens [Tokens](tokens.md), with the steps for both hosts. Paste a token on the **Account** tab |
| "Add GitHub token" or "Add Bitbucket token" | Both | The key is set to an account that has no token | Press the key. It opens the token page of that host. Make a token and paste it. Or drag a new key in its place: a new key shows all accounts |
| "Token expired" | Both | The host refused the token (HTTP 401). It expired, or it was deleted | Press the key. It opens the token page of the host. Make a new token |
| "Token needs SSO" | GitHub | The organisation uses SAML single sign-on, and the token is not authorised for it | Press the key. It opens the token list. Authorise the token there: see step 6 of [The GitHub token](tokens.md#the-github-token) |
| "Token no access" | Both | The host refused the data. The token lacks a scope, or the GitHub organisation does not allow it | On GitHub, make a token with the scopes of [The GitHub token](tokens.md#the-github-token). On Bitbucket, click the key in the Stream Deck window: the line below **Token** names the missing scope. Make a token with the four scopes of [The Bitbucket token](tokens.md#the-bitbucket-token) |
| "offline 4m" on the bottom line of the PR keys, or a dimmed summary key with a strip that says "offline 4m" | Both | Two updates from the host failed in a row, for example without a network. The time is the age of the data. See [When it updates](how-it-works.md#when-it-updates) | Nothing. The keys keep the last data. The notice goes away with the next answer |
| "paused to 14:05" on the bottom line of the PR keys, or a dimmed summary key with a pause sign and "until 14:05" | Both | The rate limit of the host. The time is when the plugin calls the host again. See [When it updates](how-it-works.md#when-it-updates) | Nothing. The keys keep the last data. The plugin tries again at that time |
| "No data" on the first slot key, with "offline" or "paused to 14:05" | Both | The host has not answered since Stream Deck started | Nothing. The other slots stay free until the first answer |
| "Loading" with three dots on a summary key | Both | The plugin waits for the first answer | Nothing. The counts show after the first answer |
| "8h old" on a dimmed Review key | Bitbucket | The count of the last review scan is old. See [The review scan](how-it-works.md#the-review-scan) | Nothing. The count is fresh again after the next scan |

The token faces show on the first slot key and on the summary keys. The **Account** tab of the settings shows the
same token problem in the line below the **Token** of that host.

## A key for all accounts shows a notice

On a key for all accounts, a notice names a host with a problem, for example "Bitbucket" and "token expired".
[One host has a problem](how-it-works.md#one-host-has-a-problem-or-has-not-answered-yet) tells where the notice
shows, and has each notice text.

- A token notice on the last slot key says "press to fix". Press it to open the token page of that host. Make a new
  token there, and paste it on the **Account** tab.
- Any other notice needs nothing from you. It goes away when the host answers.

## Every slot shows "No PR"

The token sees none of your pull requests. Click a plugin key and open the **Account** tab. Check the line below the
**Token** of the host. On GitHub, check that the token has the `repo` scope. Then check **Show PRs from** on the
**All keys** tab: your own GitHub account starts unticked. See the [settings](../README.md#settings).

## A GitHub pull request is green while a build still runs

GitHub says that everything passed, and the plugin could not read the [status history](how-it-works.md#hidden-builds)
to find the build. Look in the [log](#the-log) for "GitHub refused the status history". A token with the `repo` scope
can read it. A fine-grained token needs the repository permission **Commit statuses: Read-only**.

## A list shows the wrong account

A list profile that you open from the profile menu of Stream Deck shows the account that the last press of a summary
key saved on that deck. Go back, and press the summary key of the account that you want. See
[Lists that follow the key](how-it-works.md#lists-that-follow-the-key).

## A new Bitbucket workspace is missing

The plugin reads your workspaces once for each token, and again when Bitbucket no longer knows one of them, for
example after you leave it. After you join a workspace, restart Stream Deck.

## An approved Bitbucket pull request shows as in review

The repository asks for more approvals than the pull request has. See
[The Deploy list](how-it-works.md#the-deploy-list).

## A press on a summary key does nothing

Some decks have no bundled profile: Mobile, Studio, Stream Deck + XL and Virtual. On these, a press on My PRs,
Deploy or Review only writes a line in the log.

## The Jira site and the Jira tick

- Without a Jira token, no key shows a tick. The ticket still shows, and the second press still opens it.
- When no workspace or organisation name matches your Jira site, **Site** becomes a text field and says so. Type your
  site, such as `your-site.atlassian.net`. When the plugin found the wrong site, press **Change** and type yours.
- When Jira refuses the token, every tick goes. The line below the Jira **Token** says "Jira refused the token", and
  an **Email** field shows. Your GitHub email is often not the email of your Atlassian account. If the token is good,
  type the email of your Atlassian account there. If the token expired, make a new one: see
  [The Jira token](tokens.md#the-jira-token).
- When Jira fails in another way, the ticks keep the last status for up to 15 minutes.
- After a restart, the tick can go when the Jira site or the email came from a host whose token now fails. See
  [What the plugin finds by itself](tokens.md#what-the-plugin-finds-by-itself). Make that token work again, or type
  the site and the email on the **Account** tab.

The rest of the plugin works as usual without Jira.

## The footer of the settings

The footer of every settings page has one line for each account that is set up. It shows your name, the time of the
last update and the interval, such as `your-login · updated 14:03 · every 60 s`. With two accounts, each line starts
with the host, such as `Bitbucket · Your Name · updated 14:03 · every 2 min`. The Bitbucket interval is longer when
you have many open pull requests. Without a token, the footer says "Add a GitHub or a Bitbucket token". Below it,
**Build** shows the git tag or commit of the plugin, and the time of the build.

With a Jira token, the line below the Jira **Token** shows when Jira last answered, such as
`✓ Done tick on · 12 projects · checked 14:01`.

## The log

The plugin writes a log in the `logs` folder of its plugin folder:

- Windows: `%APPDATA%\Elgato\StreamDeck\Plugins\com.nocture.prvitals.sdPlugin\logs\`
- macOS: `~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.nocture.prvitals.sdPlugin/logs/`

Each failed call writes a line with the time that the call took. "trying again" marks a failure on the side of the
host, which the plugin tries once more. The request id names the call for the support of the host.

- GitHub: `GitHub poll failed after 10.1 s, trying again: Bad Gateway (request 0A1B:2C3D)`. A failed search of your
  review requests starts with `GitHub review search`.
- Bitbucket: `Bitbucket call failed after 10.1 s, trying again: Service Unavailable (request 0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d)`.
  When the whole update fails, a line such as `Bitbucket poll failed: Service Unavailable` or
  `Bitbucket review scan failed: Service Unavailable` follows.
- A token check that could not reach a host writes a line such as `Bitbucket token check failed: ...`.

The plugin never writes a token to the log.
