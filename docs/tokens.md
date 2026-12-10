# Tokens

The plugin needs a GitHub token. The Jira token is optional. Back to the [README](../README.md).

## The GitHub token

Use a classic token. Your organisation does not need to approve it, and one token reads every organisation that
you belong to.

1. Click a plugin key in the Stream Deck window. Press **Open the token page** in its settings, or open
   https://github.com/settings/tokens/new. On GitHub, this is **Settings › Developer settings › Personal access
   tokens › Tokens (classic) › Generate new token (classic)**.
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
| `repo` | Your open pull requests in private repositories: title, branches, draft, review decision, merge state and pipeline. Also the pull requests that wait for your review, and the default branch of each repository, which the Deploy list needs |
| `read:org` | The organisations that you belong to, for **Show PRs from** and to find your Jira site. Without it, that list has only the owners of your open pull requests |
| `user:email` | Your verified emails. Jira gets one of them with the Jira token. Without it, you type the email of your Atlassian account |

The `repo` scope can also write to your repositories, because GitHub has no read-only scope for private
repositories. The plugin only reads.

An organisation can block classic tokens. The plugin then cannot read the pull requests of that organisation.

If a key reports a token problem, see [Troubleshooting](troubleshooting.md).

## The Jira token

Without a Jira token, the keys still show the ticket, and a second press still opens it. The Jira token adds the
white tick for resolved tickets.

1. Open https://id.atlassian.com/manage-profile/security/api-tokens and sign in.
2. Press **Create API token with scopes**.
3. Give the token a name, for example `Stream Deck PR Vitals`.
4. Pick when it expires: from 1 to 365 days.
5. Select the app **Jira**.
6. Select the scope `read:jira-work`. The plugin needs no other scope.
7. Press **Create**. Copy the token.
8. Click a plugin key and open the **Account** tab of its settings. Paste the token in the **Token** field under
   **Jira**. Expect `✓ Done tick on · 12 projects` below the field, with the number of your projects. When Jira
   takes none of your GitHub emails, an **Email** field shows. Type the email of your Atlassian account there.

## What the plugin finds by itself

| What | Where it comes from |
| --- | --- |
| Your email | Your verified GitHub emails, the primary one first. Jira takes only the email of your Atlassian account, which is often your work email. When Jira takes none of them, you type it in **Email** |
| Your Jira site | The plugin tries `<name>.atlassian.net` for each of your organisations, then for your login. It takes the first site where the Jira token works. Without a Jira token, it takes the first site that exists |
| Your Jira projects | Jira's list of the projects that you can see. Only their keys count as tickets. Without a Jira token, a project counts when its key, in upper case, starts one of your branch names, such as `ABC-123-avatar` |

When no organisation name matches your site, or the plugin found the wrong one, press **Change** next to **Site** and
type your site, such as `your-site.atlassian.net`. Clear the field to let the plugin find the site again.

## What the plugin calls

- GitHub: `api.github.com`, with the GitHub token.
- Jira: the plugin reads the cloud ID of a site from `https://<site>/_edge/tenant_info`. That call needs no token.
  Then it calls Atlassian's gateway, `api.atlassian.com`, with your email and the Jira token.
- The plugin checks the tokens and looks for the site only while a plugin key that shows data is on screen, or while
  its settings are open.
