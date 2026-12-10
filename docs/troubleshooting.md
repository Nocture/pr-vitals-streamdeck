# Troubleshooting

A slot key that reports a problem looks like one of these. Back to the [README](../README.md).

![The faces for connection problems and token problems](images/problems.svg)

| What you see | Why | What to do |
| --- | --- | --- |
| "Add a token" | The settings have no token | Press the key. It opens GitHub's page for a new token, with the scopes ticked. Make a token |
| "Token expired" | GitHub refused the token (HTTP 401). It expired, or it was deleted | Press the key. It opens the same page. Make a new token |
| "Token needs SSO" | The organisation uses SAML single sign-on, and the token is not authorised for it | Press the key. It opens the token list. Authorise the token there: see step 6 of [The GitHub token](tokens.md#the-github-token) |
| "Token no access" | GitHub refused the data. The token lacks a scope, or the organisation does not allow it | Make a token with the scopes of [The GitHub token](tokens.md#the-github-token) |
| "offline 4m" on the bottom line of the PR keys, or a dimmed summary key with a strip that says "offline 4m" | Two updates from GitHub failed in a row, for example without a network. The time is the age of the data. See [When it updates](how-it-works.md#when-it-updates) | Nothing. The keys keep the last data. The notice goes away with the next answer |
| "paused to 14:05" on the bottom line of the PR keys, or a dimmed summary key with a pause sign and "until 14:05" | GitHub's rate limit. GitHub allows calls again at that time | Nothing. The keys keep the last data. The plugin waits until that time |
| "No data" on the first slot key, with "offline" or "paused to 14:05" | GitHub has not answered since Stream Deck started | Nothing. The other slots stay free until the first answer |
| "Loading" with three dots on a summary key | The plugin waits for the first answer | Nothing. The counts show after the first answer |

The token faces show on the first slot key and on the summary keys. The **Account** tab of the settings shows the
same token problem in the line below **Token**.

## Every slot shows "No PR"

The token sees none of your pull requests. Check that the token has the `repo` scope. Then click a plugin key, open
the **All keys** tab and check **Show PRs from**. See the [settings](../README.md#settings).

## A press on My PRs or Deploy does nothing

Some decks have no bundled profile: Mobile, Studio, Stream Deck + XL and Virtual. On these, a press only writes a
line in the log.

## The Jira site and the Jira tick

- Without a Jira token, no key shows a tick. The ticket still shows, and the second press still opens it.
- When no organisation name matches your Jira site, **Site** becomes a text field and says so. Type your site, such
  as `your-site.atlassian.net`. When the plugin found the wrong site, press **Change** and type yours.
- When Jira refuses the token, every tick goes. The line below the Jira **Token** says "Jira refused the token", and
  an **Email** field shows. Your GitHub email is often not the email of your Atlassian account. Type the Atlassian
  one there. If the token expired, make a new one: see [The Jira token](tokens.md#the-jira-token).
- When Jira fails in another way, the ticks keep the last status for up to 15 minutes.

The rest of the plugin works as usual without Jira.

## The footer of the settings

The footer of every settings page shows your login, the time of the last update and the interval, such as
`your-login · updated 14:03 · every 60 s`. Below it, **Build** shows the git tag or commit of the plugin, and the
time of the build.

With a Jira token, the line below the Jira **Token** shows when Jira last answered, such as
`✓ Done tick on · 12 projects · checked 14:01`.

## The log

The plugin writes a log in the `logs` folder of its plugin folder:

- Windows: `%APPDATA%\Elgato\StreamDeck\Plugins\com.nocture.prvitals.sdPlugin\logs\`
- macOS: `~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.nocture.prvitals.sdPlugin/logs/`

Each failed call to GitHub writes a line with the time that the call took, such as
`GitHub poll failed after 10.1 s, trying again: Bad Gateway (request 0A1B:2C3D)`. "trying again" marks a failure on
GitHub's side, which the plugin tries once more. The request id names the call for GitHub support.

The plugin never writes a token to the log.
