import { useState } from "react";
import { NodeCommands, validHostname } from "./NodeCommands";
import { useInlineConfirm } from "./inlineConfirm";
import { availablePorts } from "./networkPorts";
import type {
  ArpEntry,
  ConnectionType,
  DiagramNode,
  NetworkDiagram,
  NetworkPort,
  NodeCommand,
  StaticRoute,
} from "./diagrams";
import {
  interfaceMAC,
  getPorts,
  hasNetworkTarget,
  maxTTL,
  ipv4,
  legacyPortId,
  prefixLength,
  parseMAC,
  type NetworkProbe,
} from "./networkSimulation";

const cableTypes: ConnectionType[] = ["Ethernet", "Оптоволокно", "Wi-Fi"];

export function CableForm({
  diagram,
  from,
  to,
  onConnect,
  onCancel,
}: {
  diagram: NetworkDiagram;
  from: DiagramNode;
  to: DiagramNode;
  onConnect: (type: ConnectionType, fromPort?: string, toPort?: string) => void;
  onCancel: () => void;
}) {
  const confirm = useInlineConfirm();
  const [sourcePort, setSourcePort] = useState("");
  const [targetPort, setTargetPort] = useState("");
  const [type, setType] = useState<ConnectionType>("Ethernet");
  const source = availablePorts(diagram, from);
  const target = availablePorts(diagram, to);
  const first = source.some((port) => port.id === sourcePort) ? sourcePort : "";
  const second = target.some((port) => port.id === targetPort) ? targetPort : "";
  return (
    <form
      className="network-config"
      onSubmit={(event) => {
        event.preventDefault();
        confirm.ask("cable", "Подключить устройства?", () =>
          onConnect(type, first || undefined, second || undefined),
        );
      }}
    >
      <h3>Подключение интерфейсов</h3>
      <label>
        {from.name}
        <select
          aria-label="Исходный интерфейс"
          value={first}
          onChange={(event) => setSourcePort(event.target.value)}
        >
          <option value="">
            Автоматически · {source.length ? "свободный порт" : "новый порт"}
          </option>
          {source.map((port) => (
            <option key={port.id} value={port.id}>
              {port.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {to.name}
        <select
          aria-label="Целевой интерфейс"
          value={second}
          onChange={(event) => setTargetPort(event.target.value)}
        >
          <option value="">
            Автоматически · {target.length ? "свободный порт" : "новый порт"}
          </option>
          {target.map((port) => (
            <option key={port.id} value={port.id}>
              {port.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Тип подключения
        <select
          aria-label="Тип подключения"
          value={type}
          onChange={(event) => setType(event.target.value as ConnectionType)}
        >
          {cableTypes.map((kind) => (
            <option key={kind}>{kind}</option>
          ))}
        </select>
      </label>
      <p>Параметры портов можно настроить позже в свойствах устройств.</p>
      <div className="network-actions">
        {confirm.here("cable", <button className="button light">Подключить</button>)}
        <button type="button" className="button" onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}

type PortDraft = Omit<NetworkPort, "prefix" | "vlan"> & { prefix: string; vlan: string };
const makeDraft = (port: NetworkPort): PortDraft => ({
  ...port,
  prefix: String(port.prefix),
  vlan: port.vlan?.toString() ?? "",
});

export function NodeForm({
  node,
  onSave,
  onDelete,
  onSaveCommands,
  onRun,
  result,
  nodes,
  neighbors,
}: {
  node: DiagramNode;
  onRun: (command: NodeCommand) => void;
  onSaveCommands: (commands: NodeCommand[]) => void;
  result?: NetworkProbe;
  nodes: DiagramNode[];
  neighbors: string[];
  onSave: (patch: Partial<DiagramNode>) => boolean;
  onDelete: () => void;
}) {
  const confirm = useInlineConfirm();
  const [name, setName] = useState(node.name);
  const [hostname, setHostname] = useState(node.hostname ?? "");
  const [gateway, setGateway] = useState(node.gateway ?? "");
  const [ports, setPorts] = useState(() => getPorts(node).map(makeDraft));
  const [selected, setSelected] = useState(ports[0]?.id ?? "");
  const [routes, setRoutes] = useState(() =>
    (node.routes ?? [])
      .map((route) => route.network + "/" + route.prefix + " via " + route.via)
      .join("\n"),
  );
  const [arp, setArp] = useState(() =>
    (node.arp ?? [])
      .flatMap((entry) => {
        const port = getPorts(node).find((item) => item.id === entry.portId);
        return port ? [entry.ip + " " + entry.mac + " dev " + port.name] : [];
      })
      .join("\n"),
  );
  const [editing, setEditing] = useState<NodeCommand>();
  const [commandError, setCommandError] = useState("");
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const current = ports.find((port) => port.id === selected) ?? ports[0];
  function editPort(patch: Partial<PortDraft>) {
    setPorts((previous) =>
      previous.map((port) => (port.id === current.id ? { ...port, ...patch } : port)),
    );
  }
  const parent = ports.find((port) => port.id === current.parentId);
  function addPort(parent?: PortDraft) {
    const id = globalThis.crypto?.randomUUID?.() ?? String(Date.now());
    let index = parent ? 1 : 0;
    const nameFor = (n: number) => (parent ? parent.name + "." + n : "eth" + n);
    while (ports.some((port) => port.name.toLowerCase() === nameFor(index).toLowerCase())) index++;
    const next = makeDraft({
      id,
      name: nameFor(index),
      ip: "",
      prefix: 24,
      vlan: parent ? index : null,
      enabled: true,
      parentId: parent?.id,
    });
    setPorts([...ports, next]);
    setSelected(id);
  }
  function removePort() {
    const removed = ports.filter((port) => port.id === current.id || port.parentId === current.id);
    const names = new Set(removed.map((port) => port.name.toLowerCase()));
    const next = ports.filter((port) => !removed.includes(port));
    setPorts(next);
    setSelected(next[0]?.id ?? "");
    setArp((text) =>
      text
        .split("\n")
        .filter(
          (line) =>
            !names.has(
              line
                .trim()
                .split(/\s+dev\s+/)[1]
                ?.toLowerCase() ?? "",
            ),
        )
        .join("\n"),
    );
  }
  function editCommand(command?: NodeCommand) {
    setEditing(command);
    setCommandError("");
  }
  function prepareCommands(command: NodeCommand) {
    const target = hasNetworkTarget(command.kind) ? command.target.trim() : "";
    if (
      hasNetworkTarget(command.kind) &&
      !(ipv4(target) !== null || (validHostname(target) && !/^[\d.]+$/.test(target)))
    ) {
      setCommandError("Укажите IPv4-адрес или имя хоста из схемы.");
      return;
    }
    if (
      command.ttl !== undefined &&
      (!Number.isInteger(command.ttl) || command.ttl < 1 || command.ttl > maxTTL(command.kind))
    ) {
      setCommandError("Допустимый TTL: от 1 до " + maxTTL(command.kind) + ".");
      return;
    }
    const next = { ...command, target };
    const commands = node.commands ?? [];
    return commands.some((item) => item.id === next.id)
      ? commands.map((item) => (item.id === next.id ? next : item))
      : [...commands, next];
  }
  function saveCommand() {
    if (!editing) return;
    const commands = prepareCommands(editing);
    if (!commands) return;
    onSaveCommands(commands);
    editCommand();
  }
  function submit() {
    setFeedback(undefined);
    const commands = editing && prepareCommands(editing);
    if (editing && !commands) return;
    const error = (text: string) => setFeedback({ error: true, text });
    if (!name.trim() || (hostname.trim() && !validHostname(hostname.trim()))) {
      return error("Укажите название и допустимое имя хоста.");
    }
    if (gateway.trim() && ipv4(gateway.trim()) === null)
      return error("Укажите корректный IPv4-адрес шлюза.");
    const validated: NetworkPort[] = [];
    for (const port of ports) {
      const prefix = prefixLength(port.prefix.trim());
      const ip = port.ip.trim();
      const vlan = port.vlan.trim() === "" ? null : Number(port.vlan);
      const mac = port.mac?.trim() || "";
      if (
        !port.name.trim() ||
        (ip && ipv4(ip) === null) ||
        prefix === null ||
        (mac && !parseMAC(mac)) ||
        (vlan !== null && (!/^\d+$/.test(port.vlan.trim()) || vlan < 1 || vlan > 4094))
      ) {
        setSelected(port.id);
        return error("Проверьте имя интерфейса, IPv4, маску, MAC и VLAN (1–4094).");
      }
      if (validated.some((item) => item.name.toLowerCase() === port.name.trim().toLowerCase()))
        return error("Имена интерфейсов должны быть уникальными.");
      validated.push({
        ...port,
        name: port.name.trim(),
        ip,
        prefix,
        vlan,
        mac: mac.toLowerCase() || undefined,
      });
    }
    for (const port of validated) {
      if (!port.parentId) continue;
      const parentPort = validated.find((item) => item.id === port.parentId);
      if (
        !parentPort?.trunk ||
        parentPort.vlan === port.vlan ||
        port.vlan === null ||
        validated.some(
          (other) => other !== port && other.parentId === port.parentId && other.vlan === port.vlan,
        )
      ) {
        setSelected(port.id);
        return error("Сабинтерфейсу нужен транковый порт и уникальный тег VLAN на этом порту.");
      }
    }
    const staticRoutes: StaticRoute[] = [];
    for (const line of routes
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)) {
      const match = /^(\S+)\/(\d{1,2})\s+via\s+(\S+)$/.exec(line);
      if (
        !match ||
        ipv4(match[1]) === null ||
        prefixLength(match[2]) === null ||
        ipv4(match[3]) === null
      ) {
        return error("Формат маршрута: 10.0.2.0/24 via 10.0.1.1.");
      }
      staticRoutes.push({ network: match[1], prefix: Number(match[2]), via: match[3] });
    }
    const neighbors: ArpEntry[] = [];
    for (const line of arp
      .split("\n")
      .map((text) => text.trim())
      .filter(Boolean)) {
      const match = /^(\S+)\s+(\S+)\s+dev\s+(.+)$/.exec(line);
      const oldPort = match && getPorts(node).find((item) => item.name === match[3]);
      const port =
        match &&
        (validated.find((item) => item.name === match[3]) ??
          validated.find((item) => item.id === oldPort?.id));
      const address = match && ipv4(match[1]);
      const mac = match && parseMAC(match[2]);
      if (!match || !port || address === null || !mac)
        return error("Формат ARP: 10.0.0.2 02:00:00:00:00:02 dev eth0.");
      if (neighbors.some((entry) => entry.portId === port.id && ipv4(entry.ip) === address))
        return error("Запись ARP для этого IPv4 и интерфейса уже есть.");
      neighbors.push({ portId: port.id, ip: match[1], mac });
    }
    if (
      onSave({
        name: name.trim(),
        hostname: hostname.trim(),
        gateway: gateway.trim(),
        ports: validated,
        ip: validated.find((port) => port.enabled && port.ip)?.ip ?? "",
        routes: staticRoutes,
        arp: neighbors,
        ...(commands && { commands }),
      })
    ) {
      editCommand();
      setArp(
        neighbors
          .map(
            (entry) =>
              entry.ip +
              " " +
              entry.mac +
              " dev " +
              validated.find((port) => port.id === entry.portId)?.name,
          )
          .join("\n"),
      );
      setFeedback({ error: false, text: "Параметры сохранены." });
    }
  }
  return (
    <form
      className="network-config"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label>
        Имя хоста
        <input
          value={hostname}
          placeholder="host_1"
          maxLength={253}
          onChange={(event) => setHostname(event.target.value)}
        />
      </label>
      <NodeCommands
        commands={node.commands ?? []}
        onChange={onSaveCommands}
        editing={editing}
        onEdit={editCommand}
        error={commandError}
        onSave={saveCommand}
        onRun={onRun}
        result={result}
        nodes={nodes}
        neighbors={neighbors}
      />
      <fieldset className="node-address">
        <legend>IP-адрес / Маска · {current.name}</legend>
        <input
          aria-label="IPv4-адрес"
          value={current.ip}
          placeholder="10.0.0.1"
          onChange={(event) => editPort({ ip: event.target.value })}
        />
        <input
          aria-label="Маска подсети"
          value={current.prefix}
          placeholder="/24"
          onChange={(event) => editPort({ prefix: event.target.value })}
        />
      </fieldset>
      <label>
        Шлюз по умолчанию
        <input value={gateway} onChange={(event) => setGateway(event.target.value)} />
      </label>
      <details className="node-more">
        <summary>Устройство и интерфейсы</summary>
        <label>
          Название
          <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset className="network-config">
          <legend>Интерфейсы</legend>
          <label>
            Интерфейс
            <select
              aria-label="Интерфейс"
              value={current.id}
              onChange={(event) => setSelected(event.target.value)}
            >
              {ports.map((port) => (
                <option key={port.id} value={port.id}>
                  {port.name || "Без имени"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Имя интерфейса
            <input
              value={current.name}
              maxLength={32}
              onChange={(event) => editPort({ name: event.target.value })}
            />
          </label>
          <label>
            {parent ? "Тег VLAN · " + parent.name : current.trunk ? "Native VLAN" : "VLAN доступа"}
            <input
              value={current.vlan}
              placeholder="Без VLAN"
              onChange={(event) => editPort({ vlan: event.target.value })}
            />
          </label>
          <label>
            MAC-адрес
            <input
              value={current.mac ?? ""}
              placeholder={interfaceMAC(node, { ...current, prefix: 24, vlan: null })}
              onChange={(event) => editPort({ mac: event.target.value })}
            />
          </label>
          {!parent && (
            <label className="hub-checkbox">
              <input
                type="checkbox"
                checked={Boolean(current.trunk)}
                disabled={ports.some((port) => port.parentId === current.id)}
                onChange={(event) => editPort({ trunk: event.target.checked })}
              />
              Транк 802.1Q
            </label>
          )}
          <label className="hub-checkbox">
            <input
              type="checkbox"
              checked={current.enabled}
              onChange={(event) => editPort({ enabled: event.target.checked })}
            />
            Интерфейс включён
          </label>
          <div className="network-actions">
            <button type="button" className="button" onClick={() => addPort()}>
              Добавить интерфейс
            </button>
            {!parent && current.trunk && (
              <button type="button" className="button" onClick={() => addPort(current)}>
                Добавить сабинтерфейс
              </button>
            )}
            {confirm.here(
              "port",
              <button
                type="button"
                className="button"
                disabled={
                  !ports.some((port) => port.id !== current.id && port.parentId !== current.id)
                }
                onClick={() =>
                  confirm.ask(
                    "port",
                    "Удалить интерфейс, его сабинтерфейсы и соединения при сохранении?",
                    removePort,
                  )
                }
              >
                Удалить интерфейс
              </button>,
            )}
          </div>
        </fieldset>
        <label>
          Статические маршруты
          <textarea
            rows={3}
            value={routes}
            onChange={(event) => setRoutes(event.target.value)}
            placeholder="10.0.2.0/24 via 10.0.1.1"
          />
        </label>
        <label>
          Статические записи ARP
          <textarea
            rows={3}
            value={arp}
            onChange={(event) => setArp(event.target.value)}
            placeholder="10.0.0.2 02:00:00:00:00:02 dev eth0"
          />
          <small>Одна запись на строку. MAC соседа виден в свойствах его интерфейса.</small>
        </label>
      </details>
      <button className="button light node-save">Сохранить</button>
      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={feedback.error ? "hub-form-error" : ""}
        >
          {feedback.text}
        </p>
      )}
      {confirm.here(
        "node",
        <button
          type="button"
          className="button node-delete"
          onClick={() =>
            confirm.ask("node", "Удалить устройство вместе с его соединениями?", onDelete)
          }
        >
          Удалить устройство
        </button>,
      )}
    </form>
  );
}

export const portLabel = (node: DiagramNode | undefined, id?: string) =>
  node ? (getPorts(node).find((port) => port.id === (id ?? legacyPortId))?.name ?? id) : "";
