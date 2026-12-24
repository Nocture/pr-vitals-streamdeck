# Tokens

The plugin needs a token for each host that you use: GitHub, Bitbucket or both. The Jira token is optional. Back to
the [README](../README.md).

## The GitHub token

Use a classic token. Your organisation does not need to approve it, and one token reads every organisation that
you belong to.

1. Click a plugin key in the Stream Deck window. Open the **Account** tab of its settings. Under **GitHub**, press
   **Open the token page**, or open https://github.com/settings/tokens/new. On GitHub, this is **Settings ›
   Developer settings › Personal access tokens › Tokens (classic) › Generate new token (classic)**.
2. **Note**: any name, for example `Stream Deck PR Vitals`.
3. **Expiration**: pick a date. After that date, you make a new token.
4. **Select scopes**: tick **repo**, **read:org** and **user:email**. Tick nothing else. The link of the settings
   ticks them for you.
5. Press **Generate token**. Copy the token. GitHub shows it only once.
6. If your organisation uses SAML single sign-on, authorise the token for it: on the
   [token list](https://github.com/settings/tokens), press **Configure SSO** next to the token.
7. Paste the token in the **Token** field under **GitHub**. The field saves after a short delay. Then the plugin
   checks the token. Expect a line such as `✓ your-login · you@example.com` below the field.

What each scope reads:

| Scope | What the plugin reads |
| --- | --- |
| `repo` | Your open pull requests in private repositories: title, branches, draft, review decision, merge state, pipeline and commit statuses. Also the pull requests that wait for your review, and the default branch of each repository, which the Deploy list needs |
| `read:org` | The organisations that you belong to, for **Show PRs from** and to find your Jira site. Without it, that list has only the owners of your open pull requests |
| `user:email` | Your verified emails. Jira gets one of them with the Jira token. Without it, you type the email of your Atlassian account |

The `repo` scope can also write to your repositories, because GitHub has no read-only scope for private
repositories. The plugin only reads.

An organisation can block classic tokens. The plugin then cannot read the pull requests of that organisation.

If a key reports a token problem, see [Troubleshooting](troubleshooting.md).

## The Bitbucket token

1. Click a plugin key in the Stream Deck window. Open the **Account** tab of its settings. Under **Bitbucket**, press
   **Open the token page**, or open https://id.atlassian.com/manage-profile/security/api-tokens and sign in.
2. Press **Create API token with scopes**.
3. Give the token a name, for example `Stream Deck PR Vitals`.
4. Pick when it expires.
5. Select the app **Bitbucket**.
6. Select the four scopes of the table below. Select nothing else.
7. Press **Create**. Copy the token. Atlassian shows it only once.
8. Paste the token in the **Token** field under **Bitbucket**. The field saves after a short delay. Then the plugin
   checks the token. Expect a line such as `✓ Your Name · you@example.com` below the field.

What each scope reads:

| Scope | What the plugin reads |
| --- | --- |
| `read:user:bitbucket` | Your account id, your name and your emails. The plugin lists the pull requests of that account. Jira gets the email with the Jira token |
| `read:workspace:bitbucket` | The workspaces that you belong to, for **Show PRs from** and to find your Jira site |
| `read:pullrequest:bitbucket` | Your open pull requests: title, branches, draft, reviewers' states, build statuses and merge checks. Also the pull requests that wait for your review |
| `read:repository:bitbucket` | The default branch of each repository, which the Deploy list needs, and the list of your repositories, which the Review key scans |

All four scopes only read. The plugin sends the token as a bearer token, so it needs no email address.

If a key reports a token problem, see [Troubleshooting](troubleshooting.md).

## The Jira token

Without a Jira token, the keys still show the ticket, and a second press still opens it. The Jira token adds the
white tick for resolved tickets. Atlassian makes each scoped token for one app, so the Bitbucket token cannot read
Jira.

1. Open https://id.atlassian.com/manage-profile/security/api-tokens and sign in.
2. Press **Create API token with scopes**.
3. Give the token a name, for example `Stream Deck PR Vitals`.
4. Pick when it expires: from 1 to 365 days.
5. Select the app **Jira**.
6. Select the scope `read:jira-work`. The plugin needs no other scope.
7. Press **Create**. Copy the token.
8. Click a plugin key and open the **Account** tab of its settings. The **Jira** part shows once a GitHub or a
   Bitbucket token works. Paste the token in the **Token** field under **Jira**. Expect `✓ Done tick on · 12 projects`
   below the field, with the number of your projects. When Jira takes none of the emails of your accounts, an
   **Email** field shows. Type the email of your Atlassian account there.

## What the plugin finds by itself

The plugin checks the token of each account that is set up. It does this when the first key that shows data
appears, or when you open the settings of a key. Before that, it checks no token and looks for no Jira site. It
checks every account then, also one that no key on screen shows. The check gives your name, the line below **Token**
on the **Account** tab, and the site names and emails for Jira. So a GitHub key can get its Jira site from your
Bitbucket account. With two accounts, the plugin tries what Bitbucket gives first, because Bitbucket and Jira share
your Atlassian account.

| What | Where it comes from |
| --- | --- |
| Your email | The emails of your Bitbucket account, then your verified GitHub emails. Each host gives its primary email first. Jira takes only the email of your Atlassian account. A GitHub email is often a personal one. When Jira takes none of them, you type it in **Email** |
| Your Jira site | The plugin tries `<name>.atlassian.net` for each of your Bitbucket workspaces, then for each of your GitHub organisations, then for your GitHub login. It tries at most 10 sites. It takes the first site where the Jira token works. Without a Jira token, it takes the first site that exists |
| Your Jira projects | Jira's list of the projects that you can see. Only their keys count as tickets. Without a Jira token, a project counts when its key, in upper case, starts one of your branch names or follows a folder in it, such as `ABC-123-avatar` or `feature/ABC-123-avatar` |

When no workspace or organisation name matches your site, or the plugin found the wrong one, press **Change** next to
**Site** and type your site, such as `your-site.atlassian.net`. Clear the field to let the plugin find the site
again.

The plugin does not save the site and the email that it found. While it runs, it keeps them, also when the token
that gave them fails later. After a restart, it looks for them again with the tokens that work.
[Troubleshooting](troubleshooting.md#the-jira-site-and-the-jira-tick) tells what to do when that loses the tick.

## What the plugin calls

- GitHub: `api.github.com`, with the GitHub token.
- Bitbucket: `api.bitbucket.org`, with the Bitbucket token.
- Jira: the plugin reads the cloud ID of a site from `https://<site>/_edge/tenant_info`. That call needs no token.
  Then it calls Atlassian's gateway, `api.atlassian.com`, with your email and the Jira token.
- [When it updates](how-it-works.md#when-it-updates) tells when the plugin calls each host and Jira.
  [What the plugin finds by itself](#what-the-plugin-finds-by-itself) tells when it checks the tokens.

## Where the tokens are kept

The tokens are in the global settings of the plugin, which Stream Deck stores on your computer. On Windows, they are
in the Windows Credential Manager, in the entry `com.nocture.prvitals`. Stream Deck gives them only to this plugin.
A key has no token in its own settings, so a profile that you export holds no token.

A program that runs under your account can still read them. So give each token an expiry date, and only the scopes
of this page. Elgato describes this storage in its
[settings guide](https://docs.elgato.com/streamdeck/sdk/guides/settings).
