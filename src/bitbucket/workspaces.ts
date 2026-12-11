export type WorkspaceOption = { slug: string; isShown: boolean };

export function isWorkspaceShown(slug: string, choices: Record<string, boolean>): boolean {
  return !Object.hasOwn(choices, slug) || choices[slug] !== false;
}

export function shownWorkspaces(workspaces: string[], choices: Record<string, boolean>): string[] {
  return workspaces.filter((slug) => isWorkspaceShown(slug, choices));
}

export function workspaceOptions(workspaces: string[], choices: Record<string, boolean>): WorkspaceOption[] {
  return workspaces.map((slug) => ({ slug, isShown: isWorkspaceShown(slug, choices) }));
}
