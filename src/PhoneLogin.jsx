import { useEffect, useRef, useState } from "react";
import { X } from "./icons.jsx";

async function request(action, id = "") {
  const response = await fetch("/api/phone/" + action, {
    method: "POST", headers: { "X-Wardrobe": "phone", "X-Ticket": id },
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export function PhoneLogin() {
  const dialog = useRef(null);
  const [ticket, setTicket] = useState(null);
  const [message, setMessage] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);

  async function change(action) {
    setBusy(true);
    setTicket(null);
    setMessage("");
    try {
      const result = await request(action);
      if (result.image) {
        if (!dialog.current?.open) {
          await request("cancel", result.id);
          return;
        }
        setRemaining(120);
        setTicket(result);
      } else setMessage("Все сеансы входа по QR-коду завершены.");
    } catch {
      setMessage("Проверьте подключение компьютера к домашней сети и перезапустите Wardrobe.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!ticket) return;
    let closed = false;
    const timer = setInterval(async () => {
      const seconds = Math.ceil((ticket.expires - Date.now()) / 1000);
      setRemaining(Math.max(0, seconds));
      if (seconds > 0 && seconds % 2) return;
      const result = await request("status", ticket.id).catch(() => null);
      if (closed || result?.state === "waiting" && seconds > 0) return;
      setTicket(null);
      setMessage(result?.state === "connected" ? "Телефон подключён. Окно можно закрыть." : "Код больше не действует.");
    }, 1000);
    return () => { closed = true; clearInterval(timer); };
  }, [ticket]);

  if (location.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(location.hostname)) return null;
  return <>
    <button className="phone-open" aria-label="Войти с телефона" title="Войти с телефона" onClick={() => {
      dialog.current.showModal();
      change("new");
    }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 13v4h4v4m-5-1v2m7-9v3m0 5h2" />
      </svg>
      <span>Войти с телефона</span>
    </button>
    <dialog ref={dialog} className="inbox phone-dialog" aria-label="Вход с телефона" onClose={() => {
      if (ticket) request("cancel", ticket.id).catch(() => {});
      setTicket(null);
    }}>
      <header><h2>Вход с телефона</h2>
        <button aria-label="Закрыть" onClick={() => dialog.current.close()}><X size={20}/></button>
      </header>
      {ticket ? <>
        <p>Подключитесь к тому же Wi-Fi и наведите камеру телефона на код. Откройте ссылку в браузере.</p>
        <img src={ticket.image} alt="Одноразовый QR-код для входа в Wardrobe" />
        <strong>Код действует ещё {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</strong>
        <p>Код даёт полный доступ к гардеробу. Вход сохранится на 7 дней или до перезапуска сервера.</p>
      </> : <p role="status">{busy ? "Подготовка…" : message}</p>}
      <footer>
        <button disabled={busy} onClick={() => change("new")}>Новый код</button>
        <button disabled={busy} onClick={() => {
          if (confirm("Завершить все сеансы входа по QR-коду?")) change("revoke");
        }}>Отключить телефоны</button>
      </footer>
    </dialog>
  </>;
}
