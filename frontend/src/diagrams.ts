import type { ChangeMetadata } from "./activity";
import { readLocal } from "./localState";

export type DeviceType =
  | "ПК"
  | "Сервер"
  | "Роутер"
  | "Коммутатор"
  | "Файрвол"
  | "Облако"
  | "Точка доступа";

export type NetworkPort = {
  id: string;
  name: string;
  ip: string;
  prefix: number;
  vlan: number | null;
  enabled: boolean;
  mac?: string;
  trunk?: boolean;
  parentId?: string;
};
export type StaticRoute = { network: string; prefix: number; via: string };

export type ArpEntry = { portId: string; ip: string; mac: string };
export type NodeCommand = {
  id: string;
  kind: "ping" | "traceroute" | "route" | "arp";
  target: string;
  ttl?: number;
};

export type DiagramNode = {
  id: string;
  type: DeviceType;
  name: string;
  ip: string;
  hostname?: string;
  gateway?: string;
  ports?: NetworkPort[];
  routes?: StaticRoute[];
  arp?: ArpEntry[];
  commands?: NodeCommand[];
  x: number;
  y: number;
};

export type ConnectionType = "Оптоволокно" | "Wi-Fi" | "Ethernet";

export type DiagramConnection = {
  id: string;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  enabled?: boolean;
  connectionType: ConnectionType;
  label: string;
};

export type NetworkDiagram = {
  id: string;
  title: string;
  nodes: DiagramNode[];
  connections: DiagramConnection[];
  taskIds: number[];
  view?: DiagramView;
  changes?: ChangeMetadata;
};

export type DiagramView = { x: number; y: number; scale: number };

export const defaultDiagramView: DiagramView = { x: 0, y: 0, scale: 1 };
export const diagramKey = (workspaceId: number) =>
  "nodus-network-diagrams-workspace-" + workspaceId;

type LegacyDiagram = Omit<NetworkDiagram, "taskIds"> & { taskIds?: number[] };

export function legacyDiagrams(workspaceId: number, taskIds: number[]): NetworkDiagram[] {
  // Old task IDs repeat across workspaces, so the original data cannot identify its workspace.
  // Import the shared dataset once into the original Acme workspace and leave legacy keys intact.
  if (workspaceId !== 1) return [];
  const shared = readLocal<LegacyDiagram[] | null>("nodus-network-diagrams-workspace", null);
  const diagrams = Array.isArray(shared)
    ? shared
    : taskIds.flatMap((id) => {
        const entries = readLocal<LegacyDiagram[]>("nodus-network-diagrams-task-" + id, []);
        return Array.isArray(entries)
          ? entries.map((diagram) => ({ ...diagram, taskIds: [id] }))
          : [];
      });
  const merged = new Map<string, NetworkDiagram>();
  for (const diagram of diagrams) {
    const previous = merged.get(diagram.id);
    merged.set(diagram.id, {
      ...diagram,
      taskIds: [
        ...new Set([...(previous?.taskIds ?? []), ...(diagram.taskIds ?? taskIds.slice(0, 1))]),
      ],
      connections: (diagram.connections ?? []).map((connection) => ({
        ...connection,
        connectionType:
          connection.connectionType ??
          (connection.label?.toLowerCase().includes("wi-fi") ? "Wi-Fi" : "Ethernet"),
        label: connection.label ?? "",
      })),
    });
  }
  return [...merged.values()];
}

export function toggleDiagramLink(diagram: NetworkDiagram, taskId: number): NetworkDiagram {
  return {
    ...diagram,
    taskIds: diagram.taskIds.includes(taskId)
      ? diagram.taskIds.filter((id) => id !== taskId)
      : [...diagram.taskIds, taskId],
  };
}
