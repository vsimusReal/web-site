import { useEffect, useState } from "react";
import { readLocal, writeLocal } from "./localState";
import {
  eventLabels,
  formatTimestamp,
  type NotificationEvent,
  type Preferences,
} from "./preferences";


type DeliverySettings = Preferences["notifications"];
type Entry = {
  id: string;
  at: number;
  message: string;
  event: NotificationEvent | "digest";
  workspace?: string;
  read: boolean;
};
type Inbox = { entries: Entry[]; pending: Entry[] };
const emptyInbox: Inbox = { entries: [], pending: [] };

export function playNotificationSound() {
  if (typeof AudioContext === "undefined") return;
  try {
    const audio = new AudioContext();
    void audio
      .resume()
      .then(() => {
        const oscillator = audio.createOscillator();
        const volume = audio.createGain();
        oscillator.frequency.value = 660;
        volume.gain.setValueAtTime(0.08, audio.currentTime);
        volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2);
        oscillator.connect(volume).connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + 0.2);
        oscillator.onended = () => {
          void audio.close();
        };
      })
      .catch(() => {
        void audio.close();
      });
    if (audio.state === "suspended") {
      window.setTimeout(() => {
        if (audio.state === "suspended") void audio.close();
      }, 1000);
    }
  } catch {
    // Some browsers block audio outside a user interaction.
  }
}

function deliver(settings: DeliverySettings, entry: Entry) {
  if (settings.doNotDisturb) return;
  if (
    settings.push &&
    typeof Notification !== "undefined" &&
    Notification.permission === "granted"
  ) {
    try {
      new Notification(entry.workspace || "Nodus", {
        body: entry.message,
        tag: entry.id,
        silent: true,
      });
    } catch {
      // Some devices require a service worker to display system notifications.
    }
  }
  if (settings.sound) playNotificationSound();
}

function flushDigest(inbox: Inbox, settings: DeliverySettings, now: number) {
  if (!inbox.pending.length) return inbox;
  const period = settings.digest === "off" ? 0 : (settings.digest === "daily" ? 1 : 7) * 86400000;
  if (now - inbox.pending[0].at < period) return inbox;
  const relevant = inbox.pending.filter(
    (entry) => entry.event !== "digest" && settings.events[entry.event],
  );
  if (!relevant.length) return { ...inbox, pending: [] };
  const counts = Object.entries(eventLabels).flatMap(([event, label]) => {
    const count = relevant.filter((entry) => entry.event === event).length;
    return count ? [label + " — " + count] : [];
  });
  const digest: Entry = {
    at: now,
    id: globalThis.crypto?.randomUUID?.() ?? Date.now() + "-" + Math.random(),
    event: "digest",
    message: "Сводка событий (" + relevant.length + "). " + counts.join(", ") + ".",
    read: false,
  };
  deliver(settings, digest);
  return {
    entries: settings.inApp ? [digest, ...inbox.entries].slice(0, 100) : inbox.entries,
    pending: [],
  };
}

function validEntry(entry: Entry): boolean {
  return Boolean(
    entry &&
    typeof entry.id === "string" &&
    typeof entry.message === "string" &&
    typeof entry.read === "boolean" &&
    typeof entry.at === "number" &&
    Number.isFinite(new Date(entry.at).getTime()) &&
    (entry.event === "digest" || Object.prototype.hasOwnProperty.call(eventLabels, entry.event)),
  );
}

function readInbox(inboxKey: string) {
  const inbox = readLocal<Inbox | null>(inboxKey, null);
  if (!inbox || !Array.isArray(inbox.entries) || !Array.isArray(inbox.pending)) return emptyInbox;
  return {
    entries: inbox.entries.filter(validEntry).slice(0, 100),
    pending: inbox.pending.filter(validEntry).slice(0, 500),
  };
}

export function useNotifications(settings: DeliverySettings, enabled: boolean, user: string) {
  const inboxKey = "nodus-notification-inbox-" + encodeURIComponent(user.toLowerCase());
  const [inbox, setInbox] = useState(()=>emptyInbox);
  const persist = (next: Inbox) => {
    writeLocal(inboxKey, next);
    setInbox(next);
  };
  useEffect(() => {
    if (!enabled) {setInbox(emptyInbox);return;}
    setInbox(readInbox(inboxKey));
    const checkDigest = () => {
      const stored = readInbox(inboxKey);
      const flushed = flushDigest(stored, settings, Date.now());
      if (stored !== flushed) {
        writeLocal(inboxKey, flushed);
        setInbox(flushed);
      }
    };
    const sync = (event: StorageEvent) => {
      if (event.key === inboxKey) setInbox(readInbox(inboxKey));
    };
    checkDigest();
    const timer = window.setInterval(checkDigest, 30000);
    window.addEventListener("focus", checkDigest);
    window.addEventListener("storage", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkDigest);
      window.removeEventListener("storage", sync);
    };
  }, [settings, enabled, inboxKey]);

  function publish(event: NotificationEvent, message: string, workspace: string): boolean {
    if (!settings.events[event] || (!settings.inApp && !settings.push && !settings.sound))
      return false;
    const at = Date.now();
    const entry: Entry = {
      at,
      id: globalThis.crypto?.randomUUID?.() ?? Date.now() + "-" + Math.random(),
      event,
      message,
      workspace,
      read: false,
    };
    const inbox = flushDigest(readInbox(inboxKey), settings, at);
    if (settings.digest !== "off") {
      const pending = [...inbox.pending, entry];
      if (pending.length > 500) pending.splice(1, pending.length - 500);
      persist({ ...inbox, pending });
      return false;
    }
    deliver(settings, entry);
    if (settings.inApp) persist({ ...inbox, entries: [entry, ...inbox.entries].slice(0, 100) });
    return settings.inApp && !settings.doNotDisturb;
  }

  return {
    entries: inbox.entries,
    unread: inbox.entries.filter((entry) => !entry.read).length,
    publish,
    markRead() {
      const current = readInbox(inboxKey);
      persist({ ...current, entries: current.entries.map((entry) => ({ ...entry, read: true })) });
    },
  };
}
export type PublishNotification = ReturnType<typeof useNotifications>["publish"];

export default function NotificationCenter({
  entries,
  profile,
  markRead,
}: {
  entries: Entry[];
  profile: Preferences["profile"];
  markRead: () => void;
}) {
  return (
    <section className="hub-settings notification-center" aria-label="Центр уведомлений">
      <header className="advanced-inline">
        <h2>История уведомлений</h2>
        <button
          className="button"
          disabled={!entries.some((entry) => !entry.read)}
          onClick={markRead}
        >
          Отметить все прочитанными
        </button>
      </header>
      {entries.length ? (
        <ul>
          {entries.map((entry) => (
            <li key={entry.id} data-unread={!entry.read}>
              <strong>{entry.event === "digest" ? "Сводка" : eventLabels[entry.event]}</strong>
              <p>{entry.message}</p>
              <small>
                {entry.workspace && entry.workspace + " · "}
                <time dateTime={new Date(entry.at).toISOString()}>
                  {formatTimestamp(entry.at, profile)}
                </time>
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p>Уведомлений пока нет.</p>
      )}
    </section>
  );
}
