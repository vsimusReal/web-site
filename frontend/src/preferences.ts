export const preferencesKey = "nodus-preferences";

export const eventLabels = {
  assignments: "Назначения и снятие назначений",
  mentions: "Упоминания",
  statuses: "Изменения статуса задач",
  comments: "Комментарии к задачам",
  workspace: "Изменения в рабочих пространствах",
  diagrams: "Изменения сетевых схем",
} as const;

export type NotificationEvent = keyof typeof eventLabels;

const choices = {
  locale: ["ru-RU", "en-GB", "en-US"],
  dateFormat: ["short", "long", "iso"],
  clock: ["24", "12"],
  digest: ["off", "daily", "weekly"],
  entryView: ["workspace", "tasks", "diagrams"],
  assignees: ["none", "owner", "previous"],
  theme: ["graphite", "light", "system"],
  accent: ["lime", "blue", "lavender", "rose", "amber"],
  workColor: ["neutral", "blue", "sand", "plum"],
  density: ["standard", "compact"],
  radius: ["soft", "sharp", "round"],
  font: ["inter", "system"],
  gridSize: [10, 20, 40],
  sensitivity: [0.5, 1, 1.5, 2],
  textSize: [100, 115, 130],
} as const;

type Choice<K extends keyof typeof choices> = (typeof choices)[K][number];
export type Preferences = {
  version: 2;
  profile: {
    name: string;
    email: string;
    role: string;
    bio: string;
    handle: string;
    timeZone: string;
    locale: Choice<"locale">;
    dateFormat: Choice<"dateFormat">;
    clock: Choice<"clock">;
  };
  notifications: {
    events: Record<NotificationEvent, boolean>;
    inApp: boolean;
    push: boolean;
    sound: boolean;
    doNotDisturb: boolean;
    digest: Choice<"digest">;
  };
  workspace: {
    start: "home" | "recent" | number;
    entryView: Choice<"entryView">;
    assignees: Choice<"assignees">;
    autofocus: boolean;
    confirmTaskCreation: boolean;
  };
  canvas: {
    snap: boolean;
    showGrid: boolean;
    gridSize: Choice<"gridSize">;
    coordinates: boolean;
    labels: boolean;
    zoom: Choice<"sensitivity">;
    pan: Choice<"sensitivity">;
  };
  accessibility: {
    reducedMotion: boolean;
    textSize: Choice<"textSize">;
    contrast: boolean;
    shortcuts: boolean;
  };
  appearance: {
    theme: Choice<"theme">;
    accent: Choice<"accent">;
    workColor: Choice<"workColor">;
    density: Choice<"density">;
    radius: Choice<"radius">;
    font: Choice<"font">;
    scale: number;
  };
};

export const defaultPreferences: Preferences = {
  version: 2,
  profile: {
    name: "",
    email: "",
    role: "",
    bio: "",
    handle: "",
    timeZone: "system",
    locale: "ru-RU",
    dateFormat: "short",
    clock: "24",
  },
  notifications: {
    events: {
      assignments: true,
      mentions: true,
      statuses: true,
      comments: true,
      workspace: true,
      diagrams: true,
    },
    inApp: true,
    push: false,
    sound: false,
    doNotDisturb: false,
    digest: "off",
  },
  workspace: {
    start: "home",
    entryView: "workspace",
    assignees: "none",
    autofocus: true,
    confirmTaskCreation: false,
  },
  canvas: {
    snap: false,
    showGrid: true,
    gridSize: 20,
    coordinates: true,
    labels: true,
    zoom: 1,
    pan: 1,
  },
  accessibility: { reducedMotion: false, textSize: 100, contrast: false, shortcuts: true },
  appearance: {
    theme: "graphite",
    accent: "lime",
    workColor: "neutral",
    density: "standard",
    radius: "soft",
    font: "inter",
    scale: 100,
  },
};

export function isTimeZone(value: string): boolean {
  if (value === "system") return true;
  try {
    new Intl.DateTimeFormat("ru-RU", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const validEmail = (value: string) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export const validHandle = (value: string) => !value || /^[a-zA-Z0-9_]{2,24}$/.test(value);

type RecordValue = Record<string, unknown>;
const obj = (value: unknown): RecordValue =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as RecordValue) : {};

export function normalizePreferences(input: unknown): Preferences {
  const raw = obj(input);
  if (raw.version !== undefined && raw.version !== 2) return defaultPreferences;
  const legacy = raw.version === undefined;
  const profile = obj(legacy ? raw : raw.profile);
  const notifications = obj(raw.notifications);
  const events = obj(notifications.events);
  const workspace = obj(raw.workspace);
  const canvas = obj(raw.canvas);
  const accessibility = obj(legacy ? raw : raw.accessibility);
  const appearance = obj(legacy ? raw : raw.appearance);
  const d = defaultPreferences;
  const boolean = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.slice(0, max).trim() : "";
  const choice = <K extends keyof typeof choices>(
    key: K,
    value: unknown,
    fallback: Choice<K>,
  ): Choice<K> =>
    (choices[key] as readonly unknown[]).includes(value) ? (value as Choice<K>) : fallback;
  const email = text(profile.email, 254);
  const handle = text(profile.handle, 24);
  const timeZone = text(profile.timeZone, 64);
  const scale = appearance.scale;
  const start = legacy && raw.reopenWorkspace === true ? "recent" : workspace.start;
  return {
    version: 2,
    profile: {
      name: text(profile.name, 60) || d.profile.name,
      email: validEmail(email) ? email : "",
      role: text(profile.role, 80),
      bio: text(profile.bio, 240),
      handle: validHandle(handle) ? handle : "",
      timeZone: timeZone && isTimeZone(timeZone) ? timeZone : d.profile.timeZone,
      locale: choice("locale", profile.locale, d.profile.locale),
      dateFormat: choice("dateFormat", profile.dateFormat, d.profile.dateFormat),
      clock: choice("clock", profile.clock, d.profile.clock),
    },
    notifications: {
      events: {
        assignments: boolean(events.assignments, true),
        mentions: boolean(events.mentions, true),
        statuses: boolean(events.statuses, true),
        comments: boolean(events.comments, true),
        workspace: boolean(events.workspace, true),
        diagrams: boolean(events.diagrams, true),
      },
      inApp: boolean(legacy ? raw.notifications : notifications.inApp, d.notifications.inApp),
      push: boolean(notifications.push, d.notifications.push),
      sound: boolean(notifications.sound, d.notifications.sound),
      doNotDisturb: boolean(notifications.doNotDisturb, d.notifications.doNotDisturb),
      digest: choice("digest", notifications.digest, d.notifications.digest),
    },
    workspace: {
      start:
        start === "home" ||
        start === "recent" ||
        (typeof start === "number" && Number.isSafeInteger(start) && start > 0)
          ? start
          : "home",
      entryView: choice("entryView", workspace.entryView, d.workspace.entryView),
      assignees: choice("assignees", workspace.assignees, d.workspace.assignees),
      autofocus: boolean(workspace.autofocus, d.workspace.autofocus),
      confirmTaskCreation: boolean(workspace.confirmTaskCreation, d.workspace.confirmTaskCreation),
    },
    canvas: {
      snap: boolean(canvas.snap, d.canvas.snap),
      showGrid: boolean(canvas.showGrid, d.canvas.showGrid),
      gridSize: choice("gridSize", canvas.gridSize, d.canvas.gridSize),
      coordinates: boolean(canvas.coordinates, d.canvas.coordinates),
      labels: boolean(canvas.labels, d.canvas.labels),
      zoom: choice("sensitivity", canvas.zoom, d.canvas.zoom),
      pan: choice("sensitivity", canvas.pan, d.canvas.pan),
    },
    accessibility: {
      reducedMotion: boolean(accessibility.reducedMotion, d.accessibility.reducedMotion),
      textSize: choice("textSize", accessibility.textSize, d.accessibility.textSize),
      contrast: boolean(accessibility.contrast, d.accessibility.contrast),
      shortcuts: boolean(accessibility.shortcuts, d.accessibility.shortcuts),
    },
    appearance: {
      theme: choice("theme", appearance.theme, d.appearance.theme),
      accent: choice("accent", appearance.accent, d.appearance.accent),
      workColor: choice("workColor", appearance.workColor, d.appearance.workColor),
      density: choice("density", appearance.density, d.appearance.density),
      radius: choice("radius", appearance.radius, d.appearance.radius),
      font: choice("font", appearance.font, d.appearance.font),
      scale:
        typeof scale === "number" && scale >= 85 && scale <= 125 && scale % 5 === 0
          ? scale
          : d.appearance.scale,
    },
  };
}

export function parseConfiguration(json: string): Preferences {
  const input: unknown = JSON.parse(json);
  const candidate = obj(input);
  const oldAppearance = obj(candidate.appearance);
  const compatible =
    candidate.version === 2 &&
    candidate.appearance &&
    !Object.prototype.hasOwnProperty.call(oldAppearance, "workColor")
      ? {
          ...candidate,
          appearance: { ...oldAppearance, workColor: defaultPreferences.appearance.workColor },
        }
      : input;
  const parsed = normalizePreferences(compatible);
  function sameShape(value: unknown, expected: unknown): boolean {
    if (!expected || typeof expected !== "object") return value === expected;
    const source = obj(value);
    const fields = Object.entries(expected);
    return (
      Object.keys(source).length === fields.length &&
      fields.every(([key, item]) => sameShape(source[key], item))
    );
  }
  if (!sameShape(compatible, parsed))
    throw new Error(
      "Файл должен содержать полную конфигурацию Nodus версии 2 с допустимыми значениями.",
    );
  return parsed;
}

export function formatDate(value: string, profile: Preferences["profile"]): string {
  const date = new Date(value + "T00:00:00Z");
  if (!value || !Number.isFinite(date.getTime())) return "—";
  if (profile.dateFormat === "iso") return value;
  return new Intl.DateTimeFormat(profile.locale, {
    dateStyle: profile.dateFormat === "long" ? "long" : "medium",
    timeZone: "UTC",
  }).format(date);
}

export function formatTimestamp(value: number, profile: Preferences["profile"]): string {
  const timeZone = profile.timeZone === "system" ? undefined : profile.timeZone;
  const timeOptions = { timeZone, hourCycle: profile.clock === "12" ? "h12" : "h23" } as const;
  if (profile.dateFormat === "iso") {
    const fields = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
    const time = new Intl.DateTimeFormat(profile.locale, {
      ...timeOptions,
      timeStyle: "short",
    }).format(value);
    return fields + " " + time;
  }
  return new Intl.DateTimeFormat(profile.locale, {
    ...timeOptions,
    dateStyle: profile.dateFormat === "long" ? "long" : "medium",
    timeStyle: "short",
  }).format(value);
}
