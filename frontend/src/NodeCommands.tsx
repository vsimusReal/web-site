import { useInlineConfirm } from "./inlineConfirm";
import { Icon } from "./Icons";
import type { DiagramNode, NodeCommand } from "./diagrams";
import {
  defaultTTL,
  formatNetworkCommand,
  hasNetworkTarget,
  maxTTL,
  probeSucceeded,
  type NetworkProbe,
} from "./networkSimulation";
import { makePingCapture } from "./packetCapture";

export const validHostname = (value: string) => /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i.test(value);

export function ProbeDetails({ result, nodes }: { result: NetworkProbe; nodes: DiagramNode[] }) {
  if (result.diagnostic)
    return (
      <section className="network-trace" aria-label={result.diagnostic.title}>
        <strong>{result.diagnostic.title}</strong>
        {result.diagnostic.lines.length ? (
          <ul className="network-trace-steps">
            {result.diagnostic.lines.map((line, index) => (
              <li key={index}>
                <code>{line}</code>
              </li>
            ))}
          </ul>
        ) : (
          <span>Записей пока нет.</span>
        )}
      </section>
    );
  const statusNames = {
    delivered: "reply",
    invalid: "invalid configuration",
    "no-route": "network unreachable",
    timeout: "timeout",
    "host-unreachable": "destination host unreachable",
    "ip-conflict": "address conflict",
    "ttl-expired": "TTL expired",
    "no-forwarding": "destination host unreachable",
  };
  const status = result.reply?.status ?? result.request.status;
  const name = (id: string) => nodes.find((node) => node.id === id)?.name ?? id;
  return (
    <div role="status" className="network-trace" data-success={probeSucceeded(result)}>
      <strong>
        {result.trace
          ? probeSucceeded(result)
            ? "Трассировка: цель ответила"
            : "Трассировка: цель не ответила"
          : result.reply
            ? result.reply.ok
              ? "Ping: ответ получен"
              : "Ping: нет обратного пути"
            : result.request.ok
              ? "Пакет доставлен"
              : "Узел недоступен"}
      </strong>
      <code>{statusNames[status]}</code>
      <span>
        {result.request.nodes.map(name).join(" → ")}. {result.request.message} TTL:{" "}
        {result.request.ttl}.
      </span>
      {result.reply && (
        <span>
          Ответ: {result.reply.nodes.map(name).join(" → ")}. {result.reply.message} TTL:{" "}
          {result.reply.ttl}.
        </span>
      )}
      {result.trace && (
        <ol className="network-trace-steps" aria-label="Переходы трассировки">
          {result.trace.map((step) => (
            <li key={step.ttl}>
              <span>TTL {step.ttl}</span> {step.address ?? "—"} ·{" "}
              {step.status === "hop"
                ? "ICMP Time Exceeded"
                : step.status === "destination"
                  ? "Цель ответила"
                  : "Таймаут"}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function NodeCommands({
  commands,
  onChange,
  editing,
  onEdit,
  error,
  onSave,
  onRun,
  result,
  nodes,
  neighbors,
}: {
  commands: NodeCommand[];
  onChange: (commands: NodeCommand[]) => void;
  editing?: NodeCommand;
  onEdit: (command?: NodeCommand) => void;
  error: string;
  onSave: () => void;
  onRun: (command: NodeCommand) => void;
  result?: NetworkProbe;
  nodes: DiagramNode[];
  neighbors: string[];
}) {
  const confirm = useInlineConfirm();
  function download() {
    const buffer = result && makePingCapture(result);
    if (!buffer) return;
    const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.tcpdump.pcap" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nodus-ping.pcap";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="node-command-panel">
      <label>
        Выполнить команду
        <select
          aria-label="Выполнить команду"
          value={editing?.kind ?? ""}
          onChange={(event) => {
            const kind = event.target.value;
            if (kind !== "ping" && kind !== "traceroute" && kind !== "route" && kind !== "arp") {
              onEdit();
              return;
            }
            onEdit({
              kind,
              target: editing?.target ?? "",
              ttl: editing?.kind === kind ? editing.ttl : undefined,
              id: editing?.id ?? crypto.randomUUID?.() ?? String(Date.now()),
            });
          }}
        >
          <option value="">Выберите команду</option>
          <option value="ping">ping</option>
          <option value="traceroute">traceroute</option>
          <option value="route">ip route · таблица маршрутизации</option>
          <option value="arp">ip neigh · ARP-кэш</option>
        </select>
      </label>
      {editing && (
        <div className="node-command-edit">
          {hasNetworkTarget(editing.kind) && (
            <>
              <label>
                Адрес назначения
                <input
                  value={editing.target}
                  placeholder="10.0.0.2"
                  maxLength={253}
                  onChange={(event) => onEdit({ ...editing, target: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onSave();
                    }
                  }}
                />
              </label>
              <label>
                {editing.kind === "ping" ? "TTL запроса" : "Максимальный TTL"}
                <input
                  type="number"
                  min={1}
                  max={maxTTL(editing.kind)}
                  value={editing.ttl ?? ""}
                  placeholder={String(defaultTTL(editing.kind))}
                  onChange={(event) =>
                    onEdit({
                      ...editing,
                      ttl: event.target.value ? event.target.valueAsNumber : undefined,
                    })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onSave();
                    }
                  }}
                />
              </label>
            </>
          )}
          <div className="network-actions">
            <button type="button" className="button" onClick={onSave}>
              Сохранить команду
            </button>
            <button type="button" className="button" onClick={() => onEdit()}>
              Отмена
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      <div>
        <h4>Команды</h4>
        {commands.length > 0 ? (
          <ul className="node-command-list">
            {commands.map((command) => (
              <li key={command.id}>
                {confirm.here(
                  command.id,
                  <>
                    <code>{formatNetworkCommand(command)}</code>
                    <span className="node-command-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={"Запустить " + command.kind}
                        onClick={() => onRun(command)}
                      >
                        <span aria-hidden="true">▶</span>
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={"Редактировать " + command.kind}
                        onClick={() => onEdit(command)}
                      >
                        <Icon name="pen" size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={"Удалить " + command.kind}
                        onClick={() =>
                          confirm.ask(command.id, "Удалить команду?", () => {
                            onChange(commands.filter((item) => item.id !== command.id));
                            if (editing?.id === command.id) onEdit();
                          })
                        }
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </span>
                  </>,
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="node-context-hint">Добавьте команду для этого устройства.</p>
        )}
      </div>
      <div>
        <h4>Линк к (pcap)</h4>
        <p className="node-links">
          {neighbors.length ? neighbors.join(", ") : "Нет подключённых устройств"}
        </p>
        {result?.reply && !result.trace && result.request.ok && (
          <button type="button" className="button" onClick={download}>
            Скачать pcap симуляции
          </button>
        )}
      </div>
      {result && <ProbeDetails result={result} nodes={nodes} />}
    </div>
  );
}
