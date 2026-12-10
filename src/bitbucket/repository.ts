import { bitbucketGet, unexpectedResponseError } from "./http";

const REPOSITORY_QUERY = { fields: "mainbranch.name" };

export async function fetchDefaultBranch(token: string, workspace: string, repository: string): Promise<string> {
  const path = `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repository)}`;
  const body = (await bitbucketGet(token, path, REPOSITORY_QUERY)) as { mainbranch?: { name?: unknown } | null } | null;
  const name = body?.mainbranch?.name;
  if (typeof name !== "string") throw unexpectedResponseError();
  return name;
}
