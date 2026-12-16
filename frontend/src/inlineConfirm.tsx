import { useState, type ReactNode } from "react";

type Confirmation = { key: string; message: string; action: () => void };

export function useInlineConfirm() {
  const [pending, setPending] = useState<Confirmation>();
  const clear = () => setPending(undefined);

  return {
    clear,
    ask(key: string, message: string, action: () => void) {
      setPending({ key, message, action });
    },
    here(key: string, trigger?: ReactNode) {
      if (pending?.key !== key) return trigger;
      return (
        <span
          className="inline-confirm"
          role="group"
          aria-label={pending.message}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              clear();
            }
          }}
        >
          <span>{pending.message}</span>
          <span className="inline-confirm-buttons">
            <button
              type="button"
              className="button light"
              onClick={() => {
                clear();
                pending.action();
              }}
            >
              Подтвердить
            </button>
            <button type="button" className="button" autoFocus onClick={clear}>
              Отмена
            </button>
          </span>
        </span>
      );
    },
  };
}
