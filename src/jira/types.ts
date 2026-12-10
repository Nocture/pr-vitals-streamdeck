export type JiraStatus = { name: string; isResolved: boolean };

export type JiraCredentials = { email: string; token: string };

/** What a Jira call needs: the site, by its cloud id, and the credentials that the site accepts. */
export type JiraAccess = { cloudId: string; credentials: JiraCredentials };
