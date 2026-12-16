import { useLayoutEffect } from "react";
import { defaultPreferences, type Preferences } from "./preferences";

export function useAppearance(preferences: Preferences) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = preferences.appearance.theme;
    root.dataset.accent = preferences.appearance.accent;
    root.dataset.workColor = preferences.appearance.workColor;
    root.dataset.density = preferences.appearance.density;
    root.dataset.radius = preferences.appearance.radius;
    root.dataset.font = preferences.appearance.font;
    root.dataset.motion = preferences.accessibility.reducedMotion ? "reduced" : "system";
    root.dataset.contrast = preferences.accessibility.contrast ? "high" : "standard";
    root.style.setProperty("--text-scale", String(preferences.accessibility.textSize / 100));
    const scale = String(preferences.appearance.scale / 100);
    root.style.setProperty("--ui-scale", scale);
    root.style.zoom = scale;
  }, [preferences]);
}

type AppearanceFields = Preferences["appearance"];

export default function Settings({
  value,
  onChange,
}: {
  value: AppearanceFields;
  onChange: (patch: Partial<AppearanceFields>) => void;
}) {
  return (
    <div className="appearance-theme-settings">
      <h2>Тема и интерфейс</h2>
      <label>
        <span id="appearance-theme">Тема</span>
        <select
          aria-labelledby="appearance-theme"
          value={value.theme}
          onChange={(event) => onChange({ theme: event.target.value as AppearanceFields["theme"] })}
        >
          <option value="graphite">Графитовая</option>
          <option value="light">Светлая</option>
          <option value="system">Системная</option>
        </select>
      </label>
      <label>
        <span id="appearance-accent">Цвет акцента</span>
        <select
          aria-labelledby="appearance-accent"
          value={value.accent}
          onChange={(event) =>
            onChange({ accent: event.target.value as AppearanceFields["accent"] })
          }
        >
          <option value="lime">Лайм</option>
          <option value="blue">Голубой</option>
          <option value="lavender">Лавандовый</option>
          <option value="rose">Розовый</option>
          <option value="amber">Янтарный</option>
        </select>
      </label>
      <label>
        <span id="appearance-work-color">Цвет рабочих поверхностей</span>
        <select
          aria-labelledby="appearance-work-color"
          value={value.workColor}
          onChange={(event) =>
            onChange({ workColor: event.target.value as AppearanceFields["workColor"] })
          }
        >
          <option value="neutral">Нейтральный</option>
          <option value="blue">Голубой</option>
          <option value="sand">Песочный</option>
          <option value="plum">Сливовый</option>
        </select>
      </label>
      <label>
        <span id="appearance-density">Плотность</span>
        <select
          aria-labelledby="appearance-density"
          value={value.density}
          onChange={(event) =>
            onChange({ density: event.target.value as AppearanceFields["density"] })
          }
        >
          <option value="standard">Обычная</option>
          <option value="compact">Компактная</option>
        </select>
      </label>
      <label>
        <span id="appearance-radius">Скругления</span>
        <select
          aria-labelledby="appearance-radius"
          value={value.radius}
          onChange={(event) =>
            onChange({ radius: event.target.value as AppearanceFields["radius"] })
          }
        >
          <option value="soft">Обычные</option>
          <option value="sharp">Минимальные</option>
          <option value="round">Выраженные</option>
        </select>
      </label>
      <label>
        <span id="appearance-font">Шрифт</span>
        <select
          aria-labelledby="appearance-font"
          value={value.font}
          onChange={(event) => onChange({ font: event.target.value as AppearanceFields["font"] })}
        >
          <option value="inter">Inter</option>
          <option value="system">Системный</option>
        </select>
      </label>
      <label>
        Масштаб интерфейса · {value.scale}%
        <input
          type="range"
          min="85"
          max="125"
          step="5"
          value={value.scale}
          onChange={(event) => onChange({ scale: event.target.valueAsNumber })}
        />
      </label>
      <button
        className="button"
        onClick={() =>
          onChange({
            theme: defaultPreferences.appearance.theme,
            accent: defaultPreferences.appearance.accent,
            workColor: defaultPreferences.appearance.workColor,
            density: defaultPreferences.appearance.density,
            radius: defaultPreferences.appearance.radius,
            font: defaultPreferences.appearance.font,
            scale: defaultPreferences.appearance.scale,
          })
        }
      >
        Сбросить оформление
      </button>
      <p className="modal-notice">Изменения сохраняются автоматически в этом браузере.</p>
    </div>
  );
}
