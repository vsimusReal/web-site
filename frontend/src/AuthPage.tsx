import { api, setToken } from "./api";

import { useState } from "react";

type AuthPageProps = {
  onLogin: () => void;
};

export default function AuthPage({ onLogin }: AuthPageProps) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [username,setUsername]=useState("");
  const [code,setCode]=useState("");
  const [verify,setVerify]=useState(false);
  const [busy,setBusy]=useState(false);

  const [notice, setNotice] = useState("");

  const requestCode = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api('/register', 'POST', {username: username.trim(), email: email.trim(), password});
      setCode("");
      setVerify(true);
      setNotice("Код отправлен на " + email.trim() + ". Он действует 10 минут.");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith("Код уже отправлен")) setVerify(true);
      setError(message === "username or email already exists"
        ? "Имя занято или почта уже подтверждена. Попробуйте другое имя или войдите."
        : message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    if (isRegister && !verify) {
      if (password !== confirmPassword) {
        setError("Пароли не совпадают");
        return;
      }
      await requestCode();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (verify) {
        await api('/verify-email', 'POST', {email: email.trim(), code});
        setVerify(false);
        setIsRegister(false);
        setCode("");
        setNotice("Почта подтверждена. Теперь можно войти.");
      }
      const result = await api('/login', 'POST', {email: email.trim(), password});
      setToken(result.token);
      onLogin();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === "invalid email or password") {
        setError("Проверьте почту и пароль. Для первого входа подтвердите почту.");
        return;
      }
      setError(message === "invalid or expired verification code"
        ? "Код неверный или срок действия истёк. Запросите новый код."
        : message);
    } finally {
      setBusy(false);
    }
  };

  const styles = {
    page: {
      minHeight: "100vh",
      background: "var(--surface-page)",
      color: "var(--ui-text)",
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      fontFamily: "var(--font-sans)",
      padding: "24px",
    } as React.CSSProperties,

    card: {
      width: "100%",
      maxWidth: "420px",
      background: "light-dark(#f4f5f7, #19191d)",
      border: "1px solid light-dark(#cbd0d8, #333337)",
      borderRadius: "calc(16px * var(--ui-radius))",
      padding: "36px",
    } as React.CSSProperties,

    logo: {
      fontSize: "calc(28px * var(--text-scale, 1))",
      fontWeight: 800,
      letterSpacing: "3px",
      color: "var(--accent-text)",
      textAlign: "center" as const,
      marginBottom: "8px",
    },

    subtitle: {
      textAlign: "center" as const,
      color: "light-dark(#5c6370, #7d7d87)",
      marginBottom: "32px",
      fontSize: "calc(13px * var(--text-scale, 1))",
    },

    label: {
      display: "block",
      fontSize: "calc(13px * var(--text-scale, 1))",
      marginBottom: "8px",
      color: "light-dark(#272a31, #c5c5ca)",
    },

    input: {
      width: "100%",
      boxSizing: "border-box" as const,
      background: "var(--surface-input)",
      border: "1px solid light-dark(#cbd0d8, #39393e)",
      borderRadius: "calc(8px * var(--ui-radius))",
      padding: "13px",
      color: "var(--ui-text)",
      fontSize: "calc(14px * var(--text-scale, 1))",
      marginBottom: "20px",
      outline: "none",
    },

    button: {
      width: "100%",
      padding: "14px",
      border: "none",
      borderRadius: "calc(8px * var(--ui-radius))",
      background: "var(--accent-fill)",
      color: "var(--accent-on-fill)",
      fontWeight: 700,
      fontSize: "calc(14px * var(--text-scale, 1))",
      cursor: "pointer",
      marginTop: "8px",
    },

    switch: {
      textAlign: "center" as const,
      marginTop: "24px",
      color: "light-dark(#4c525f, #9999a2)",
      fontSize: "calc(13px * var(--text-scale, 1))",
    },

    link: {
      background: "none",
      border: "none",
      color: "var(--accent-text)",
      cursor: "pointer",
      fontSize: "calc(13px * var(--text-scale, 1))",
      marginLeft: "5px",
    },
  };

  return (
    <main style={styles.page}>
      <section className="auth-card" style={styles.card}>
        <div style={styles.logo}>NODUS</div>

        <p style={styles.subtitle}>
          {verify ? "Подтвердите почту" : isRegister
            ? "Создайте аккаунт для работы в NODUS"
            : "Войдите, чтобы продолжить работу"}
        </p>

        <form onSubmit={handleSubmit}>
          {notice && <p role="status">{notice}</p>}
          {isRegister && !verify && <label style={styles.label}>Имя пользователя<input style={styles.input} value={username} onChange={e=>setUsername(e.target.value)} required minLength={3} maxLength={32}/></label>}
          {verify && <label style={styles.label}>Код из письма<input style={styles.input} value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" maxLength={6} required pattern="[0-9]{6}" /></label>}
          {!verify && <>
          <label style={styles.label}>Email</label>

          <input
            style={styles.input}
            type="email"
            autoComplete="email" placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <label style={styles.label}>Пароль</label>

          <input
            style={styles.input}
            type={showPassword ? "text" : "password"}
            autoComplete={isRegister ? "new-password" : "current-password"} placeholder={isRegister ? "Минимум 8 символов" : "Введите пароль"} minLength={isRegister ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          {isRegister && (
            <>
              <label style={styles.label}>Повторите пароль</label>

              <input
                style={styles.input}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password" placeholder="Повторите пароль"
                value={confirmPassword}
                onChange={(e) =>
                  setConfirmPassword(e.target.value)
                }
                required
              />
            </>
          )}

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              color: "light-dark(#4c525f, #9999a2)",
              fontSize: "calc(12px * var(--text-scale, 1))",
              marginBottom: "16px",
            }}
          >
            <input
              type="checkbox"
              checked={showPassword}
              onChange={(e) => setShowPassword(e.target.checked)}
              style={{ width: "14px", margin: 0 }}
            />
            Показать пароль
          </label>

          </>}
          {error && (
            <p style={{ color: "#ff7777", fontSize: "calc(13px * var(--text-scale, 1))" }}>
              {error}
            </p>
          )}

          <button type="submit" disabled={busy} style={styles.button}>
            {verify ? "Подтвердить почту" : isRegister ? "Получить код на почту" : "Войти"}
          </button>
          {verify && (
            <div style={styles.switch}>
              <button type="button" disabled={busy} style={styles.link} onClick={requestCode}>
                Отправить код повторно
              </button>
              <button type="button" disabled={busy} style={styles.link} onClick={() => {
                setVerify(false);
                setCode("");
                setError("");
                setNotice("");
              }}>Изменить данные</button>
            </div>
          )}
        </form>

        <div style={styles.switch}>
          {isRegister
            ? "Уже есть аккаунт?"
            : "Ещё нет аккаунта?"}

          <button
            type="button"
            disabled={busy}
            style={styles.link}
            onClick={() => {
              setIsRegister(!isRegister);setVerify(false);setCode("");setNotice("");
              setError("");
            }}
          >
            {isRegister ? "Войти" : "Создать аккаунт"}
          </button>
        </div>
      </section>
    </main>
  );
}

