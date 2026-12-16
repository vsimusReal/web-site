const basePath = new URL(import.meta.env.BASE_URL, window.location.origin).pathname.replace(/\/$/, "");

export type Route = { workspaceId: number | null; diagramId?: string };

export function workspacePath(workspaceId?: number | null, diagramId?: string) {
  if (workspaceId == null) return basePath + "/";
  const path = basePath + "/workspaces/" + workspaceId;
  if (diagramId === undefined) return path;
  return path + "/diagrams" + (diagramId ? "/" + encodeURIComponent(diagramId) : "");
}

export function readRoute(): Route {
  const path = window.location.pathname.slice(basePath.length);
  const match = /^\/workspaces\/(\d+)(\/diagrams(?:\/([^/]+))?)?\/?$/.exec(path);
  if (!match) return { workspaceId: null };
  try {
    return { workspaceId: Number(match[1]), diagramId: match[2] ? decodeURIComponent(match[3] ?? "") : undefined };
  } catch {
    return { workspaceId: Number(match[1]) };
  }
}
