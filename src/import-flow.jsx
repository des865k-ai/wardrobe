import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash, X, UploadSimple, Play } from "@phosphor-icons/react";
import "./import-flow.css";

async function request(route = "", method = "GET", data) {
  const response = await fetch("/api/import/jobs" + route, { method, headers: { "X-Wardrobe": "analyze" }, body: JSON.stringify(data), cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Не удалось обновить очередь");
  return result;
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Не удалось прочитать фото"));
    reader.readAsDataURL(file);
  });
}

export function WardrobeImportFlow({ onGarmentApproved }) {
  const dialog = useRef(null);
  const picker = useRef(null);
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const analyzing = jobs.some(job => job.running);
  const refresh = useCallback(() => request().then(setJobs).catch(e => setError(e.message)), []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if ((dialog.current?.open || analyzing) && !document.hidden) refresh(); }, 4000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, analyzing]);

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e.message);
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  function upload(files) {
    const photos = Array.from(files);
    if (!photos.length) return;
    if (!dialog.current.open) dialog.current.showModal();
    run(async () => {
      for (const file of photos) {
        if (file.size > 18 * 1024 * 1024) throw new Error("Размер фото превышает 18 МБ");
        await request("", "POST", { imageDataUrl: await readPhoto(file) });
      }
    });
  }

  useEffect(() => {
    function receive(e) {
      const files = (e.dataTransfer || e.clipboardData)?.files;
      if (!files?.length) return;
      e.preventDefault();
      if (!document.querySelector(".viewer")) upload(files);
    }
    const prevent = e => e.preventDefault();
    window.addEventListener("paste", receive);
    window.addEventListener("drop", receive);
    window.addEventListener("dragover", prevent);
    return () => {
      window.removeEventListener("paste", receive);
      window.removeEventListener("drop", receive);
      window.removeEventListener("dragover", prevent);
    };
  });

  return <>
    <button className="add-piece" onClick={() => { refresh(); dialog.current.showModal(); }}>
      <Plus size={18} /> Добавить{analyzing ? " · Анализ" : jobs.length > 0 && " · " + jobs.length}
    </button>
    <dialog className="inbox" ref={dialog} aria-label="Добавить вещи">
      <header><h2>Новые вещи</h2>
        <button aria-label="Закрыть" onClick={() => dialog.current.close()}><X size={20}/></button>
      </header>
      <input hidden ref={picker} type="file" multiple accept="image/jpeg,image/png,image/webp"
        onChange={e => { upload(e.target.files); e.target.value = ""; }} />
      <button className="drop" disabled={busy} onClick={() => picker.current.click()}>
        <UploadSimple size={28} />
        {busy ? "Сохраняем…" : "Выберите или перетащите фото"}
        <small>Одна вещь на фото · JPG, PNG, WebP до 18 МБ</small>
      </button>
      <p>При запуске анализа Codex получит фото вещи и подтверждённый фронтальный снимок, если он есть.</p>
      {error && <p role="alert">{error}</p>}
      {jobs.map(job => {
        return <article key={job.id}>
          <div className="comparison">
            <img src={job.original} alt="Исходное фото" />
            {job.card && <img src={job.card} alt={job.metadata.name} />}
          </div>
          <p>{job.running ? "Terra готовит карточку…" : job.metadata?.name || "Фото загружено"}</p>
          {job.error && <p role="alert">{job.error}</p>}
          <small>GPT-6.1 Terra · Высокое усилие</small>
          <footer>
            {job.card && !job.running && <button disabled={busy} onClick={() => run(async () => {
              onGarmentApproved(await request("/" + job.id + "/approve", "POST", { card: job.card }));
              if (jobs.length === 1) dialog.current.close();
            })}>В гардероб</button>}
            <button disabled={busy || analyzing} onClick={() => run(() => request("/" + job.id + "/analyze", "POST"))}>
              <Play size={15}/>{job.running ? "Анализ…" : job.card || job.error ? "Повторить" : "Запустить анализ"}
            </button>
            <button aria-label="Удалить из очереди" disabled={busy || job.running} onClick={() => {
              if (confirm("Удалить фото и карточку из очереди?")) run(() => request("/" + job.id, "DELETE"));
            }}><Trash size={18}/></button>
          </footer>
        </article>;
      })}
    </dialog>
  </>;
}
