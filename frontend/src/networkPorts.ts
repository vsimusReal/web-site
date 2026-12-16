import type { DiagramConnection, DiagramNode, NetworkDiagram, NetworkPort } from "./diagrams";
import { getPorts, legacyPortId, portIsUsed } from "./networkSimulation";

export function availablePorts(diagram: NetworkDiagram, node: DiagramNode) {
  return getPorts(node).filter(
    (port) => port.enabled && !port.parentId && !portIsUsed(diagram, node.id, port.id),
  );
}

export function connectDiagramNodes(
  diagram: NetworkDiagram,
  link: DiagramConnection,
  sourcePortId?: string,
  targetPortId?: string,
): NetworkDiagram | undefined {
  const source = diagram.nodes.find((node) => node.id === link.from);
  const target = diagram.nodes.find((node) => node.id === link.to);
  if (
    !source ||
    !target ||
    source === target ||
    diagram.connections.some((item) => item.id === link.id)
  )
    return;

  const sourcePorts = availablePorts(diagram, source);
  const targetPorts = availablePorts(diagram, target);
  const requestedSource = sourcePorts.find((port) => port.id === sourcePortId);
  const requestedTarget = targetPorts.find((port) => port.id === targetPortId);
  if ((sourcePortId && !requestedSource) || (targetPortId && !requestedTarget)) return;

  const matchingSource =
    requestedSource ??
    (requestedTarget
      ? sourcePorts.find((port) => compatible(port, requestedTarget))
      : sourcePorts.find((port) => targetPorts.some((candidate) => compatible(port, candidate))));
  const fromPort =
    matchingSource ?? sourcePorts[0] ?? makePort(source, requestedTarget ?? targetPorts[0]);
  const toPort =
    requestedTarget ??
    targetPorts.find((port) => compatible(port, fromPort)) ??
    targetPorts[0] ??
    makePort(target, fromPort);

  return {
    ...diagram,
    nodes: diagram.nodes.map((node) =>
      node === source
        ? addPort(source, fromPort)
        : node === target
          ? addPort(target, toPort)
          : node,
    ),
    connections: [...diagram.connections, { ...link, fromPort: fromPort.id, toPort: toPort.id }],
  };

  function makePort(node: DiagramNode, peer?: NetworkPort): NetworkPort {
    const names = new Set(getPorts(node).map((port) => port.name.toLowerCase()));
    const usedIds = new Set(getPorts(node).map((port) => port.id));
    for (const connection of diagram.connections) {
      if (connection.from === node.id) usedIds.add(connection.fromPort ?? legacyPortId);
      if (connection.to === node.id) usedIds.add(connection.toPort ?? legacyPortId);
    }
    let number = 0;
    while (names.has("eth" + number) || usedIds.has("eth" + number)) number++;
    const name = "eth" + number;
    return {
      id: name,
      name,
      ip: "",
      prefix: 24,
      enabled: true,
      vlan: peer?.vlan ?? null,
      trunk: peer?.trunk,
    };
  }

  function addPort(node: DiagramNode, port: NetworkPort) {
    const ports = getPorts(node);
    return ports.some((item) => item.id === port.id) ? node : { ...node, ports: [...ports, port] };
  }
}

function compatible(a: NetworkPort, b: NetworkPort) {
  return Boolean(a.trunk) === Boolean(b.trunk) && a.vlan === b.vlan;
}
