import { useId, useRef, useState, type ReactNode } from "react";
import { readSettingsFile } from "./fileSafety";
import { useInlineConfirm } from "./inlineConfirm";
import { Icon } from "./Icons";
import { playNotificationSound } from "./notifications";
import {
  defaultPreferences,
  eventLabels,
  formatTimestamp,
  isTimeZone,
  normalizePreferences,
  parseConfiguration,
  validEmail,
  validHandle,
  type NotificationEvent,
  type Preferences,
} from "./preferences";

const tabs = [
  ["theme", "Тема и цвета"],
  ["profile", "Профиль"],
  ["notifications", "Уведомления"],
  ["workspace", "Рабочие пространства"],
  ["canvas", "Сетевые схемы"],
  ["accessibility", "Доступность"],
  ["data", "Данные и сессия"],
] as const;
type Tab = (typeof tabs)[number][0];
type Field = { label: string; control: ReactNode; keywords?: string; standalone?: boolean };

const timeZones = [
  "system",
  "UTC",
  "Europe/Moscow",
  "Europe/Berlin",
  "Europe/London",
  "Asia/Dubai",
  "Asia/Tbilisi",
  "Asia/Yekaterinburg",
  "Asia/Almaty",
  "Asia/Tokyo",
  "America/New_York",
  "America/Los_Angeles",
];
const shortcutText =
  "N — новая задача, G — схемы, стрелки на холсте — перемещение, +/− — масштаб, 0 — вписать схему.";

export default function AdvancedSettings({
  area,
  themePanel,
  value,
  workspaces,
  onSave,
  onClearCache,
  onSignOut,
  onClearStatus,
  syncStatus,
}: {
  area: "profile" | "appearance";
  themePanel?: ReactNode;
  value: Preferences;
  workspaces: { id: number; name: string }[];
  onSave: (value: Preferences, base: Preferences) => boolean;
  onClearCache: () => boolean;
  onClearStatus: () => void;
  onSignOut: () => void;
  syncStatus: string;
}) {
  const idPrefix = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Tab>(area === "profile" ? "profile" : "theme");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ base: Preferences; draft: Preferences } | null>(null);
  const confirm = useInlineConfirm();
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" ? "unavailable" : Notification.permission,
  );
  const draft = editing?.draft ?? value;
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);
  const setDraft = (next: Preferences) =>
    setEditing((current) => ({ base: current?.base ?? value, draft: next }));
  const edit = <K extends Exclude<keyof Preferences, "version">>(
    key: K,
    patch: Partial<Preferences[K]>,
  ) => {
    setDraft({ ...draft, [key]: { ...draft[key], ...patch } });
    setStatus(undefined);
  };
  const save = (next = draft) => {
    const { profile } = next;
    const error = !profile.name.trim()
      ? "Укажите отображаемое имя."
      : !validEmail(profile.email.trim())
        ? "Проверьте формат контактного email."
        : !validHandle(profile.handle.trim())
          ? "Псевдоним должен содержать 2–24 латинские буквы, цифры или знаки подчёркивания."
          : !isTimeZone(profile.timeZone.trim())
            ? "Укажите часовой пояс IANA, например Europe/Moscow, или system."
            : "";
    if (error) {
      setTab("profile");
      setQuery("");
      setStatus({ text: error, error: true });
      return;
    }
    if (onSave(normalizePreferences(next), editing?.base ?? value)) {
      setEditing(null);
      setStatus({ text: "Настройки сохранены в этом браузере." });
    }
  };
  const restoreDefaults = () => {
    const next =
      area === "profile"
        ? {
            ...value,
            profile: defaultPreferences.profile,
            notifications: defaultPreferences.notifications,
          }
        : {
            ...value,
            workspace: defaultPreferences.workspace,
            canvas: defaultPreferences.canvas,
            accessibility: defaultPreferences.accessibility,
          };
    if (onSave(next, value)) {
      setEditing(null);
      setStatus({ text: "Значения по умолчанию восстановлены." });
    }
  };
  const exportConfiguration = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "nodus-preferences-v2.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus({ text: "Сохранённая конфигурация экспортирована." });
  };
  const importConfiguration = async (file?: File) => {
    if (!file) return;
    if (file.size > 65536) {
      setStatus({ text: "Файл настроек должен быть не больше 64 КБ.", error: true });
      return;
    }
    try {
      const next = parseConfiguration(await readSettingsFile(file));
      const replaceDraft = () => {
        setDraft(next);
        setStatus({ text: "Файл проверен. Нажмите «Сохранить», чтобы применить настройки." });
      };
      if (dirty) confirm.ask("import", "Заменить несохранённые изменения импортом?", replaceDraft);
      else replaceDraft();
    } catch (error) {
      setStatus({
        text:
          error instanceof SyntaxError
            ? "Файл не содержит корректный JSON."
            : error instanceof Error
              ? error.message
              : "Файл не удалось прочитать.",
        error: true,
      });
    }
  };

  const input = (
    label: string,
    value: string,
    update: (value: string) => void,
    maxLength: number,
    options?: { type?: string; list?: string; keywords?: string },
  ): Field => ({
    label,
    keywords: options?.keywords,
    control: (
      <input
        aria-label={label}
        type={options?.type ?? "text"}
        maxLength={maxLength}
        list={options?.list}
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    ),
  });
  function select<T extends string | number>(
    label: string,
    value: T,
    options: readonly (readonly [T, string])[],
    update: (next: T) => void,
  ): Field {
    return {
      label,
      keywords: options.map(([, name]) => name).join(" "),
      control: (
        <select
          aria-label={label}
          value={value}
          onChange={(e) => {
            const next = options.find(([id]) => String(id) === e.target.value);
            if (next) update(next[0]);
          }}
        >
          {options.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      ),
    };
  }
  const checkbox = (
    label: string,
    checked: boolean,
    update: (next: boolean) => void,
    keywords?: string,
  ): Field => ({
    label,
    keywords,
    standalone: true,
    control: (
      <label className="hub-checkbox advanced-check">
        <input type="checkbox" checked={checked} onChange={(e) => update(e.target.checked)} />
        {label}
      </label>
    ),
  });
  const actions = (label: string, control: ReactNode, keywords?: string): Field => ({
    label,
    control,
    keywords,
  });
  const sensitivities = [
    [0.5, "0,5×"],
    [1, "1×"],
    [1.5, "1,5×"],
    [2, "2×"],
  ] as const;
  const startOptions: [Preferences["workspace"]["start"], string][] = [
    ["home", "Список рабочих пространств"],
    ["recent", "Последнее открытое пространство"],
    ...workspaces.map(({ id, name }): [number, string] => [id, name]),
  ];
  if (
    typeof draft.workspace.start === "number" &&
    !workspaces.some(({ id }) => id === draft.workspace.start)
  ) {
    startOptions.push([draft.workspace.start, "Сохранённое пространство недоступно"]);
  }
  const fields: Record<Tab, Field[]> = {
    theme: [
      actions("Тема и цвета", themePanel, "тема цвет акцент плотность скругления шрифт масштаб"),
    ],
    profile: [
      input("Отображаемое имя", draft.profile.name, (name) => edit("profile", { name }), 60, {
        keywords: "имя владельца",
      }),
      input("Контактный email", draft.profile.email, (email) => edit("profile", { email }), 254, {
        type: "email",
        keywords: "почта",
      }),
      input("Должность или роль", draft.profile.role, (role) => edit("profile", { role }), 80),
      actions(
        "Биография или статус",
        <textarea
          aria-label="Биография или статус"
          rows={3}
          maxLength={240}
          value={draft.profile.bio}
          onChange={(e) => edit("profile", { bio: e.target.value })}
        />,
      ),
      input(
        "Псевдоним для @упоминаний",
        draft.profile.handle,
        (handle) => edit("profile", { handle }),
        24,
        { keywords: "логин" },
      ),
      input(
        "Часовой пояс",
        draft.profile.timeZone,
        (timeZone) => edit("profile", { timeZone }),
        64,
        { list: idPrefix + "-zones", keywords: "время timezone IANA" },
      ),
      select(
        "Язык дат и чисел",
        draft.profile.locale,
        [
          ["ru-RU", "Русский (Россия)"],
          ["en-GB", "Английский (Великобритания)"],
          ["en-US", "Английский (США)"],
        ],
        (locale) => edit("profile", { locale }),
      ),
      select(
        "Формат даты",
        draft.profile.dateFormat,
        [
          ["short", "Сокращённый"],
          ["long", "Полный"],
          ["iso", "ГГГГ-ММ-ДД"],
        ],
        (dateFormat) => edit("profile", { dateFormat }),
      ),
      select(
        "Формат времени",
        draft.profile.clock,
        [
          ["24", "24 часа"],
          ["12", "12 часов"],
        ],
        (clock) => edit("profile", { clock }),
      ),
      actions(
        "Предпросмотр даты и времени",
        <output>{formatTimestamp(Date.now(), normalizePreferences(draft).profile)}</output>,
      ),
    ],
    notifications: [
      ...Object.entries(eventLabels).map(([event, label]) =>
        checkbox(label, draft.notifications.events[event as NotificationEvent], (enabled) =>
          edit("notifications", { events: { ...draft.notifications.events, [event]: enabled } }),
        ),
      ),
      checkbox(
        "Уведомления в приложении",
        draft.notifications.inApp,
        (inApp) => edit("notifications", { inApp }),
        "центр история",
      ),
      checkbox(
        "Системные уведомления браузера",
        draft.notifications.push,
        (push) => edit("notifications", { push }),
        "push канал",
      ),
      actions(
        "Разрешение браузера",
        <div className="advanced-inline">
          <span>
            {permission === "granted"
              ? "Разрешено"
              : permission === "denied"
                ? "Заблокировано в настройках браузера"
                : permission === "unavailable"
                  ? "Недоступно в этом браузере"
                  : "Разрешение ещё не выдано"}
          </span>
          {permission === "default" && (
            <button
              type="button"
              className="button"
              onClick={async () => {
                try {
                  setPermission(await Notification.requestPermission());
                } catch {
                  setStatus({ text: "Браузер не смог запросить разрешение.", error: true });
                }
              }}
            >
              Разрешить уведомления
            </button>
          )}
        </div>,
        "push фоновая доставка",
      ),
      checkbox(
        "Звуковой сигнал",
        draft.notifications.sound,
        (sound) => edit("notifications", { sound }),
        "звук канал audio",
      ),
      actions(
        "Проверка звука",
        <button type="button" className="button" onClick={playNotificationSound}>
          Воспроизвести сигнал
        </button>,
      ),
      actions(
        "Email-уведомления",
        <p>Почтовая доставка требует подключения сервера.</p>,
        "email почта",
      ),
      checkbox(
        "Не беспокоить",
        draft.notifications.doNotDisturb,
        (doNotDisturb) => edit("notifications", { doNotDisturb }),
        "тихий режим dnd",
      ),
      select(
        "Частота сводок",
        draft.notifications.digest,
        [
          ["off", "Отдельные уведомления"],
          ["daily", "Ежедневная сводка"],
          ["weekly", "Еженедельная сводка"],
        ],
        (digest) => edit("notifications", { digest }),
      ),
      actions(
        "Когда доставляются уведомления",
        <p>
          В браузере уведомления работают при открытом приложении. «Не беспокоить» отключает
          всплывающие сообщения, системные уведомления и звук. При включённом канале приложения
          события остаются в центре уведомлений. Сводка появляется в центре после окончания периода.
        </p>,
      ),
    ],
    workspace: [
      select("Открывать при входе", draft.workspace.start, startOptions, (start) =>
        edit("workspace", { start }),
      ),
      select(
        "При переходе в пространство",
        draft.workspace.entryView,
        [
          ["workspace", "Страница пространства"],
          ["tasks", "Сразу открыть список задач"],
          ["diagrams", "Сразу открыть сетевые схемы"],
        ],
        (entryView) => edit("workspace", { entryView }),
      ),
      select(
        "Участники новой задачи",
        draft.workspace.assignees,
        [
          ["none", "Выбирать каждый раз"],
          ["owner", "Назначать владельца"],
          ["previous", "Брать из последней задачи пространства"],
        ],
        (assignees) => edit("workspace", { assignees }),
      ),
      checkbox("Автофокус на названии новой задачи", draft.workspace.autofocus, (autofocus) =>
        edit("workspace", { autofocus }),
      ),
      checkbox(
        "Запрашивать подтверждение перед созданием задачи",
        draft.workspace.confirmTaskCreation,
        (confirmTaskCreation) => edit("workspace", { confirmTaskCreation }),
        "критические действия",
      ),
    ],
    canvas: [
      checkbox("Показывать сетку", draft.canvas.showGrid, (showGrid) =>
        edit("canvas", { showGrid }),
      ),
      checkbox(
        "Привязывать устройства к сетке",
        draft.canvas.snap,
        (snap) => edit("canvas", { snap }),
        "привязка шаг узел",
      ),
      select(
        "Шаг сетки",
        draft.canvas.gridSize,
        [
          [10, "10"],
          [20, "20"],
          [40, "40"],
        ],
        (gridSize) => edit("canvas", { gridSize }),
      ),
      checkbox("Показывать координаты", draft.canvas.coordinates, (coordinates) =>
        edit("canvas", { coordinates }),
      ),
      checkbox("Подписи устройств и связей", draft.canvas.labels, (labels) =>
        edit("canvas", { labels }),
      ),
      select("Чувствительность зума", draft.canvas.zoom, sensitivities, (zoom) =>
        edit("canvas", { zoom }),
      ),
      select("Чувствительность панорамирования", draft.canvas.pan, sensitivities, (pan) =>
        edit("canvas", { pan }),
      ),
    ],
    accessibility: [
      checkbox(
        "Уменьшить анимацию",
        draft.accessibility.reducedMotion,
        (reducedMotion) => edit("accessibility", { reducedMotion }),
        "reduced motion",
      ),
      select(
        "Размер текста",
        draft.accessibility.textSize,
        [
          [100, "100%"],
          [115, "115%"],
          [130, "130%"],
        ],
        (textSize) => edit("accessibility", { textSize }),
      ),
      checkbox("Повысить контраст текста и границ", draft.accessibility.contrast, (contrast) =>
        edit("accessibility", { contrast }),
      ),
      checkbox(
        "Горячие клавиши",
        draft.accessibility.shortcuts,
        (shortcuts) => edit("accessibility", { shortcuts }),
        "shortcuts комбинации",
      ),
      actions("Список горячих клавиш", <p>{shortcutText}</p>),
    ],
    data: [
      actions(
        "Экспорт настроек",
        <button type="button" className="button" onClick={exportConfiguration}>
          Скачать JSON
        </button>,
        "резервная копия",
      ),
      actions(
        "Импорт настроек",
        confirm.here(
          "import",
          <button type="button" className="button" onClick={() => fileRef.current?.click()}>
            Выбрать JSON
          </button>,
        ),
        "восстановление загрузка файл",
      ),
      actions(
        "Кэш и черновики",
        confirm.here(
          "cache",
          <button
            type="button"
            className="button"
            onClick={() =>
              confirm.ask("cache", "Очистить историю и черновики?", () => {
                if (!onClearCache()) {
                  setStatus({ text: "Браузер не разрешил очистить историю.", error: true });
                  return;
                }
                setEditing(null);
                onClearStatus();
                setStatus({ text: "История недавних пространств и открытые черновики очищены." });
              })
            }
          >
            Очистить кэш и черновики
          </button>,
        ),
        "очистка история приватность",
      ),
      actions(
        "Активная сессия",
        <div className="advanced-inline">
          <span>Текущая вкладка · демонстрационный вход</span>
          {confirm.here(
            "signout",
            <button
              type="button"
              className="button"
              onClick={() => {
                if (dirty)
                  confirm.ask("signout", "Выйти и сбросить несохранённые изменения?", onSignOut);
                else onSignOut();
              }}
            >
              Выйти из сессии
            </button>,
          )}
        </div>,
        "безопасность устройства пароль токены",
      ),
      actions(
        "Хранение данных",
        <p>
          Профиль и настройки хранятся в этом браузере. Экспорт включает контактный email, если он
          указан. У демонстрационного входа нет серверных паролей, токенов и списка удалённых
          устройств.
        </p>,
      ),
    ],
  };

  const sectionTabs = tabs.filter(([id]) =>
    area === "profile"
      ? id === "profile" || id === "notifications" || id === "data"
      : id === "theme" || id === "workspace" || id === "canvas" || id === "accessibility",
  );
  const filter = query.trim().toLocaleLowerCase("ru-RU");
  const visible = sectionTabs.flatMap(([id, label]) => {
    if (!filter && tab !== id) return [];
    const options = fields[id].filter((field) =>
      (label + " " + field.label + " " + (field.keywords ?? ""))
        .toLocaleLowerCase("ru-RU")
        .includes(filter),
    );
    return options.length ? [{ id, label, options }] : [];
  });

  return (
    <section
      className="hub-settings advanced-settings"
      aria-label={area === "profile" ? "Настройки профиля" : "Оформление"}
    >
      <label className="advanced-search">
        <Icon name="search" size={16} />
        <input
          type="search"
          aria-label="Поиск по настройкам"
          placeholder="Поиск по настройкам"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <nav className="advanced-tabs" aria-label="Разделы настроек">
        {sectionTabs.map(([id, label]) => (
          <button
            type="button"
            className="button"
            key={id}
            aria-current={!filter && tab === id ? "page" : undefined}
            onClick={() => {
              setTab(id);
              confirm.clear();
              setQuery("");
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <datalist id={idPrefix + "-zones"}>
        {timeZones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      <input
        ref={fileRef}
        aria-label="Файл конфигурации"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void importConfiguration(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {visible.length === 0 && <p>По запросу ничего не найдено.</p>}
      {visible.map(({ id, label, options }) => (
        <section key={id} className="advanced-group" aria-label={label}>
          {id === "theme" ? (
            themePanel
          ) : (
            <>
              <h2>{label}</h2>
              {options.map(({ label: name, control, standalone }) => (
                <div key={name} className="advanced-field">
                  {!standalone && <span>{name}</span>}
                  {control}
                </div>
              ))}
            </>
          )}
        </section>
      ))}
      <div className="advanced-save" hidden={tab === "theme" && !filter && !dirty && !syncStatus}>
        <button type="button" className="button light" disabled={!dirty} onClick={() => save()}>
          Сохранить
        </button>
        <button
          type="button"
          className="button"
          disabled={!editing}
          onClick={() => {
            setEditing(null);
            onClearStatus();
            setStatus({ text: "Несохранённые изменения сброшены." });
          }}
        >
          Сбросить изменения
        </button>
        {confirm.here(
          "defaults",
          <button
            type="button"
            className="button"
            onClick={() =>
              confirm.ask(
                "defaults",
                "Восстановить значения по умолчанию для этого раздела?",
                restoreDefaults,
              )
            }
          >
            Восстановить значения по умолчанию
          </button>,
        )}
        <p
          role={status?.error ? "alert" : "status"}
          className={status?.error ? "hub-form-error" : ""}
        >
          {status?.text ||
            (dirty
              ? "Есть несохранённые изменения."
              : "Настройки синхронизируются между вкладками этого браузера.")}
        </p>
        {syncStatus && <p role="status">{syncStatus}</p>}
      </div>
    </section>
  );
}
