import type {
  ArpEntry,
  DiagramConnection,
  DiagramNode,
  NetworkDiagram,
  NodeCommand,
  NetworkPort,
} from "./diagrams";

export const legacyPortId = "eth0";
export const getPorts = (node: DiagramNode): NetworkPort[] =>
  node.ports ?? [
    {
      id: legacyPortId,
      name: legacyPortId,
      ip: node.ip || "",
      prefix: 24,
      vlan: null,
      enabled: true,
    },
  ];
export const bridges = (node: DiagramNode) =>
  node.type === "Коммутатор" || node.type === "Точка доступа";
export const forwards = (node: DiagramNode) => node.type === "Роутер" || node.type === "Файрвол";
export const portIsUsed = (diagram: NetworkDiagram, node: string, port: string) =>
  diagram.connections.some(
    (link) =>
      (link.from === node && (link.fromPort ?? legacyPortId) === port) ||
      (link.to === node && (link.toPort ?? legacyPortId) === port),
  );

export function ipv4(value: string): number | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return null;
  const parts = value.split(".").map(Number);
  return parts.every((part) => part <= 255)
    ? parts.reduce((number, part) => number * 256 + part, 0)
    : null;
}

export function prefixLength(value: string): number | null {
  value = value.trim().replace(/^\/(?=\d{1,2}$)/, "");
  if (/^\d{1,2}$/.test(value)) return Number(value) <= 32 ? Number(value) : null;
  const dotted = ipv4(value);
  if (dotted === null) return null;
  const bits = dotted.toString(2).padStart(32, "0");
  return /^1*0*$/.test(bits) ? bits.replace(/0/g, "").length : null;
}

const subnetMatches = (address: number, network: number, prefix: number) =>
  Math.floor(address / 2 ** (32 - prefix)) === Math.floor(network / 2 ** (32 - prefix));

type Port = { key: string; node: DiagramNode; config: NetworkPort; ip: number | null };
type Step = { port: Port; link?: DiagramConnection };
type TraceStatus =
  | "delivered"
  | "invalid"
  | "no-route"
  | "timeout"
  | "host-unreachable"
  | "ip-conflict"
  | "ttl-expired"
  | "no-forwarding";
export type NetworkHop = { linkId: string; from: string; to: string; ttl: number };
export type NetworkTrace = {
  ok: boolean;
  status: TraceStatus;
  message: string;
  nodes: string[];
  links: string[];
  hops: NetworkHop[];
  ttl: number;
  sourceIP?: string;
  targetIP?: string;
  responderIP?: string;
};
type TraceStep = { ttl: number; status: "hop" | "destination" | "timeout"; address?: string };
type NetworkDiagnostic = { title: string; lines: string[] };
export type NetworkProbe = {
  request: NetworkTrace;
  reply?: NetworkTrace;
  trace?: TraceStep[];
  diagnostic?: NetworkDiagnostic;
};
export type ArpCache = Map<string, ArpEntry[]>;
export const hasNetworkTarget = (kind: NodeCommand["kind"]) =>
  kind === "ping" || kind === "traceroute";
const portKey = (node: string, port: string) => node + "/" + port;

export const defaultTTL = (kind: NodeCommand["kind"]) => (kind === "ping" ? 64 : 30);
export const maxTTL = (kind: NodeCommand["kind"]) => (kind === "ping" ? 255 : 64);

export function parseMAC(value: string) {
  return /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(value) &&
    (Number.parseInt(value.slice(0, 2), 16) & 1) === 0 &&
    value !== "00:00:00:00:00:00"
    ? value.toLowerCase()
    : null;
}

export function interfaceMAC(node: DiagramNode, port: NetworkPort) {
  const physical = getPorts(node).find((item) => item.id === port.parentId) ?? port;
  const configured = parseMAC(port.mac ?? "") ?? parseMAC(physical.mac ?? "");
  if (configured) return configured;
  let hash = 2166136261;
  for (const char of node.id + "/" + physical.id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const suffix = (hash >>> 0).toString(16).padStart(8, "0").match(/../g) ?? [];
  return ["02", "00", ...suffix].join(":");
}

function ipText(address: number) {
  return [24, 16, 8, 0].map((bits) => (address >>> bits) & 255).join(".");
}

function networkText(address: number, prefix: number) {
  const size = 2 ** (32 - prefix);
  return ipText(Math.floor(address / size) * size) + "/" + prefix;
}

function validPrefix(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 32;
}

function interfaceAddress(config: NetworkPort) {
  const address = ipv4(config.ip);
  if (
    address === null ||
    address < 2 ** 24 ||
    Math.floor(address / 2 ** 24) === 127 ||
    address >= 224 * 2 ** 24 ||
    !validPrefix(config.prefix)
  )
    return null;
  if (config.prefix >= 31) return address;
  const block = 2 ** (32 - config.prefix);
  const host = address % block;
  return host === 0 || host === block - 1 ? null : address;
}

function unavailable(source: string, message: string, ttl: number): NetworkTrace {
  return { ok: false, status: "invalid", message, nodes: [source], links: [], hops: [], ttl };
}

export function simulateNetwork(
  diagram: NetworkDiagram,
  sourceId: string,
  targetId: string,
  ping: boolean,
  targetAddress?: string,
  hopLimit?: number,
  arpCache: ArpCache = new Map(),
): NetworkProbe {
  const kind = ping ? "ping" : "traceroute";
  const limit =
    hopLimit !== undefined &&
    Number.isInteger(hopLimit) &&
    hopLimit >= 1 &&
    hopLimit <= maxTTL(kind)
      ? hopLimit
      : defaultTTL(kind);
  const vlanIds = new Set(
    diagram.nodes.flatMap((node) =>
      getPorts(node).flatMap((port) => (port.vlan === null ? [] : [port.vlan])),
    ),
  );
  const portsByNode = new Map(
    diagram.nodes.map((node) => {
      const configs = getPorts(node);
      const active = configs.filter(
        (port) =>
          port.enabled &&
          (!port.parentId ||
            configs.some(
              (parent) =>
                parent.id === port.parentId && !parent.parentId && parent.enabled && parent.trunk,
            )),
      );
      const tagged = bridges(node)
        ? active.flatMap((port) =>
            port.trunk && !port.parentId
              ? [...vlanIds].map((vlan): NetworkPort => ({
                  id: port.id + ":tag:" + vlan,
                  name: port.name + "." + vlan,
                  parentId: port.id,
                  vlan,
                  ip: "",
                  prefix: 24,
                  enabled: true,
                }))
              : [],
          )
        : [];
      const members = [...active, ...tagged].map((config): Port => ({
        key: portKey(node.id, config.id),
        node,
        config,
        ip: interfaceAddress(config),
      }));
      return [node.id, members] as const;
    }),
  );
  const outgoing = new Map<string, Step[]>();
  const connect = (from: Port, to: Port, link?: DiagramConnection) => {
    const steps = outgoing.get(from.key) ?? [];
    steps.push({ port: to, link });
    outgoing.set(from.key, steps);
  };
  for (const link of diagram.connections) {
    if (link.enabled === false) continue;
    const from = portsByNode.get(link.from) ?? [];
    const to = portsByNode.get(link.to) ?? [];
    const a = from.find(
      ({ config }) => !config.parentId && config.id === (link.fromPort ?? legacyPortId),
    );
    const b = to.find(
      ({ config }) => !config.parentId && config.id === (link.toPort ?? legacyPortId),
    );
    if (!a || !b) continue;
    // Untagged hosts need no VLAN setting when plugged into a switch access port.
    const untaggedHost = (port: Port) =>
      !bridges(port.node) && !port.config.trunk && port.config.vlan === null;
    if (
      a.config.vlan === b.config.vlan ||
      (bridges(a.node) && untaggedHost(b)) ||
      (bridges(b.node) && untaggedHost(a))
    ) {
      connect(a, b, link);
      connect(b, a, link);
    }
    if (a.config.trunk && b.config.trunk) {
      const tags = new Map(
        to
          .filter(({ config }) => config.parentId === b.config.id)
          .map((port) => [port.config.vlan, port]),
      );
      for (const port of from.filter(({ config }) => config.parentId === a.config.id)) {
        const peer = tags.get(port.config.vlan);
        if (!peer || port.config.vlan === null) continue;
        connect(port, peer, link);
        connect(peer, port, link);
      }
    }
  }
  for (const members of portsByNode.values()) {
    if (!members.length || !bridges(members[0].node)) continue;
    const vlans = new Map<number | null, Port[]>();
    for (const port of members) {
      const group = vlans.get(port.config.vlan) ?? [];
      group.push(port);
      vlans.set(port.config.vlan, group);
    }
    for (const group of vlans.values())
      for (const from of group) for (const to of group) if (from !== to) connect(from, to);
  }

  function resolveNextHop(start: Port, address: number) {
    const ip = ipText(address);
    const entries = arpCache.get(start.node.id) ?? [];
    const matchesEntry = (entry: ArpEntry) =>
      entry.portId === start.config.id && ipv4(entry.ip) === address;
    const fixed = start.node.arp?.find(matchesEntry);
    const learned = entries.find(matchesEntry);
    const queue: Step[][] = [[{ port: start }]];
    const visited = new Set([start.key]);
    const matches: Step[][] = [];
    for (const path of queue) {
      const current = path[path.length - 1].port;
      if (current.node !== start.node && current.ip === address) matches.push(path);
      if (current.key !== start.key && !bridges(current.node)) continue;
      for (const step of outgoing.get(current.key) ?? []) {
        if (visited.has(step.port.key)) continue;
        visited.add(step.port.key);
        queue.push([...path, step]);
      }
    }
    const using = fixed ?? learned;
    if (using) {
      const known = matches.find((path) => {
        const { node, config } = path[path.length - 1].port;
        return interfaceMAC(node, config) === using.mac;
      });
      if (known) return { path: known };
      if (fixed) return { badNeighbor: true };
      arpCache.set(
        start.node.id,
        entries.filter((entry) => !matchesEntry(entry)),
      );
    }
    if (matches.length !== 1) return { duplicate: matches.length > 1 };
    const path = matches[0];
    const { node, config } = path[path.length - 1].port;
    arpCache.set(start.node.id, [
      ...entries.filter((entry) => !matchesEntry(entry)),
      {
        portId: start.config.id,
        ip,
        mac: interfaceMAC(node, config),
      },
    ]);
    return { path };
  }

  function routeFor(node: DiagramNode, destination: number) {
    const candidates = (portsByNode.get(node.id) ?? [])
      .filter((port) => port.ip !== null)
      .sort((a, b) => b.config.prefix - a.config.prefix);
    function bestPorts(address: number, gateway = false) {
      const matching = candidates.filter(
        (port) =>
          subnetMatches(address, port.ip!, port.config.prefix) && (!gateway || address !== port.ip),
      );
      return matching.filter((port) => port.config.prefix === matching[0].config.prefix);
    }
    const connected = bestPorts(destination);
    const direct = connected.length
      ? [{ ports: connected, address: destination, prefix: connected[0].config.prefix }]
      : [];
    const routes = [
      ...(node.routes ?? []),
      ...(node.gateway ? [{ network: "0.0.0.0", prefix: 0, via: node.gateway }] : []),
    ];
    const routed = routes.flatMap((route) => {
      const network = ipv4(route.network);
      if (
        network === null ||
        !validPrefix(route.prefix) ||
        !subnetMatches(destination, network, route.prefix)
      )
        return [];
      const address = ipv4(route.via);
      const ports = address === null ? [] : bestPorts(address, true);
      return [{ ports, address, prefix: route.prefix }];
    });
    return [...direct, ...routed].sort((a, b) => b.prefix - a.prefix)[0];
  }

  const usablePorts = (id: string) =>
    (portsByNode.get(id) ?? []).filter((port) => port.ip !== null);
  const sources = usablePorts(sourceId);
  const targets = usablePorts(targetId).filter(
    (port) => !targetAddress || port.ip === ipv4(targetAddress),
  );
  const targetIP = targetAddress ? ipv4(targetAddress) : null;
  if (!sources.length || (!targets.length && (targetId || targetIP === null))) {
    const node = !sources.length ? sourceId : targetId;
    const name = diagram.nodes.find((item) => item.id === node)?.name ?? node;
    const message = name + ": интерфейс выключен или указан неверный IPv4-адрес либо маска.";
    return { request: unavailable(sourceId, message, limit) };
  }

  function walk(
    origin: DiagramNode,
    destination: number,
    ttlStart: number,
    originatingIP?: string,
  ): NetworkTrace {
    const nodes = [origin.id];
    const hops: NetworkHop[] = [];
    let ttl = ttlStart;
    let current = origin;
    let sourceIP = originatingIP;
    let responderIP: string | undefined;
    const finish = (status: TraceStatus, message: string): NetworkTrace => ({
      ok: status === "delivered",
      status,
      message,
      nodes,
      links: hops.map((hop) => hop.linkId),
      hops,
      ttl,
      sourceIP,
      targetIP: ipText(destination),
      responderIP,
    });

    for (;;) {
      const local = usablePorts(current.id).find((port) => port.ip === destination);
      if (local) {
        sourceIP ??= local.config.ip;
        return finish("delivered", "Доставлено на локальный интерфейс.");
      }
      const next = routeFor(current, destination);
      if (!next)
        return finish(
          "no-route",
          current.name +
            ": нет маршрута в сеть назначения. Проверьте маску, шлюз или статический маршрут.",
        );
      const [firstPort, ...otherPorts] = next.ports;
      if (!firstPort || next.address === null) {
        return finish(
          "no-route",
          current.name + ": следующий шлюз не входит в локальную подсеть активного интерфейса.",
        );
      }
      // Multiple interfaces can announce the same subnet while reaching different L2 links.
      let port = firstPort;
      let segment = resolveNextHop(port, next.address);
      for (const candidate of otherPorts) {
        if (segment.path) break;
        const attempt = resolveNextHop(candidate, next.address);
        if (attempt.path) {
          port = candidate;
          segment = attempt;
        }
      }
      sourceIP ??= port.config.ip;
      if (!segment.path) {
        if (segment.badNeighbor)
          return finish(
            "host-unreachable",
            current.name + ": статическая запись ARP не ведёт к нужному интерфейсу.",
          );
        if (segment.duplicate)
          return finish("ip-conflict", current.name + ": конфликт IPv4 в сегменте.");
        return finish(
          "timeout",
          current.name +
            ": таймаут ARP для " +
            ipText(next.address) +
            ". Проверьте кабель, состояние интерфейсов и VLAN.",
        );
      }
      let previous = port.node.id;
      for (const step of segment.path.slice(1)) {
        const id = step.port.node.id;
        if (step.link) hops.push({ linkId: step.link.id, from: previous, to: id, ttl });
        if (nodes[nodes.length - 1] !== id) nodes.push(id);
        previous = id;
      }
      const reached = segment.path[segment.path.length - 1].port;
      responderIP = reached.config.ip;
      if (reached.ip === destination) return finish("delivered", "Пакет доставлен.");
      if (!forwards(reached.node))
        return finish(
          "no-forwarding",
          reached.node.name + ": устройство не пересылает IPv4-пакеты между сетями.",
        );
      ttl--;
      if (ttl === 0)
        return finish("ttl-expired", reached.node.name + ": TTL исчерпан (ICMP Time Exceeded).");
      current = reached.node;
    }
  }

  function response(request: NetworkTrace, responder: Port) {
    const source = sources.find((port) => port.config.ip === request.sourceIP);
    return source
      ? walk(responder.node, source.ip!, defaultTTL("ping"), responder.config.ip)
      : undefined;
  }

  function pingTarget(address: number, target?: Port): NetworkProbe {
    const request = walk(sources[0].node, address, limit);
    return { request, reply: request.ok && target ? response(request, target) : undefined };
  }

  function traceTarget(address: number, target?: Port): NetworkProbe {
    const trace: TraceStep[] = [];
    for (let ttl = 1; ttl <= limit; ttl++) {
      const request = walk(sources[0].node, address, ttl);
      if (request.ok) {
        const reply = target && response(request, target);
        trace.push({
          ttl,
          status: reply?.ok ? "destination" : "timeout",
          address: reply?.ok ? ipText(address) : undefined,
        });
        return { request, reply, trace };
      }
      const routerId = request.nodes[request.nodes.length - 1];
      const router =
        request.status === "ttl-expired"
          ? usablePorts(routerId).find((port) => port.config.ip === request.responderIP)
          : undefined;
      const reply = router && response(request, router);
      trace.push({
        ttl,
        status: reply?.ok ? "hop" : "timeout",
        address: reply?.ok ? router?.config.ip : undefined,
      });
      if (request.status !== "ttl-expired" || ttl === limit) return { request, trace };
    }
    return { request: unavailable(sourceId, "Устройство назначения недоступно.", limit), trace };
  }

  const testTarget = ping ? pingTarget : traceTarget;
  if (!targets.length && targetIP !== null) return testTarget(targetIP);
  const [firstTarget, ...remainingTargets] = targets;
  let best = testTarget(firstTarget.ip!, firstTarget);
  if (probeSucceeded(best)) return best;
  for (const target of remainingTargets) {
    const probe = testTarget(target.ip!, target);
    if (probeSucceeded(probe)) return probe;
    if (
      (!best.request.ok && probe.request.ok) ||
      (best.request.ok === probe.request.ok && probe.request.hops.length > best.request.hops.length)
    )
      best = probe;
  }
  return best;
}

export function probeSucceeded(result: NetworkProbe) {
  return result.request.ok && (result.reply?.ok ?? true);
}

export function runNetworkCommand(
  diagram: NetworkDiagram,
  source: string,
  command: NodeCommand,
  arpCache: ArpCache = new Map(),
): NetworkProbe {
  if (!hasNetworkTarget(command.kind)) return diagnoseNode(diagram, source, command.kind, arpCache);
  const address = ipv4(command.target);
  const candidates = diagram.nodes.filter((node) =>
    address === null
      ? node.hostname?.toLowerCase() === command.target.toLowerCase()
      : getPorts(node).some((port) => ipv4(port.ip) === address),
  );
  if (candidates.length === 1) {
    return simulateNetwork(
      diagram,
      source,
      candidates[0].id,
      command.kind === "ping",
      address === null ? undefined : command.target,
      command.ttl,
      arpCache,
    );
  }
  if (address !== null && !candidates.length) {
    return simulateNetwork(
      diagram,
      source,
      "",
      command.kind === "ping",
      command.target,
      command.ttl,
      arpCache,
    );
  }
  return {
    request: unavailable(
      source,
      candidates.length
        ? "В схеме несколько узлов с таким адресом или именем."
        : "Узел назначения не найден. Укажите адрес или имя из этой схемы.",
      command.ttl ?? defaultTTL(command.kind),
    ),
  };
}

export function formatNetworkCommand(command: NodeCommand) {
  if (command.kind === "route") return "ip route";
  if (command.kind === "arp") return "ip neigh";
  const ping = command.kind === "ping";
  const ttl = command.ttl === undefined ? "" : (ping ? "-t " : "-m ") + command.ttl + " ";
  return (ping ? "ping -c 1 " : "traceroute ") + ttl + command.target;
}

export function runDiagramChecks(diagram: NetworkDiagram, arpCache: ArpCache = new Map()) {
  return diagram.nodes.flatMap((node) =>
    (node.commands ?? []).map((command) => ({
      label: (node.hostname || node.name) + " · " + formatNetworkCommand(command),
      kind: command.kind,
      result: runNetworkCommand(diagram, node.id, command, arpCache),
    })),
  );
}

function diagnoseNode(
  diagram: NetworkDiagram,
  source: string,
  kind: NodeCommand["kind"],
  cache: ArpCache,
): NetworkProbe {
  const node = diagram.nodes.find((item) => item.id === source);
  const ports = node ? getPorts(node) : [];
  let lines: string[];
  if (kind === "route") {
    lines = ports.flatMap((port) => {
      const address = interfaceAddress(port);
      const parent = ports.find((item) => item.id === port.parentId);
      return !port.enabled ||
        (port.parentId && (!parent?.enabled || !parent.trunk)) ||
        address === null
        ? []
        : [
            networkText(address, port.prefix) +
              " dev " +
              port.name +
              " src " +
              port.ip +
              " · подключённый",
          ];
    });
    lines.push(
      ...(node?.routes ?? []).map(
        (route) => route.network + "/" + route.prefix + " via " + route.via + " · статический",
      ),
    );
    if (node?.gateway) lines.push("default via " + node.gateway);
  } else {
    const fixed = node?.arp ?? [];
    const learned = (cache.get(source) ?? []).filter(
      (entry) =>
        !fixed.some((item) => item.portId === entry.portId && ipv4(item.ip) === ipv4(entry.ip)),
    );
    lines = [...fixed, ...learned].map(
      (entry, index) =>
        entry.ip +
        " dev " +
        (ports.find((port) => port.id === entry.portId)?.name ?? entry.portId) +
        " lladdr " +
        entry.mac +
        (index < fixed.length ? " · статический" : " · изученный"),
    );
  }
  const title = kind === "route" ? "Таблица маршрутизации" : "ARP-кэш";
  return {
    request: {
      ...unavailable(source, title, 0),
      ok: Boolean(node),
      status: node ? "delivered" : "invalid",
    },
    diagnostic: { title, lines },
  };
}
