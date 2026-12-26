import { useCallback, useEffect, useState } from "react";

const disclosure = "GPT-6.1 Terra · Высокое усилие. Codex получит примерку, карточки вещей и подтверждённое фронтальное фото, если оно есть.";
const endpoint = "/api/import/finals";

// Inline just the image layers so the SVG can be rasterized by the browser
// without fetching external resources or losing nested shoe clipping.
async function snapshot(svg) {
  const copy = svg.cloneNode(true);
  copy.setAttribute("width", "800");
  copy.setAttribute("height", "1800");
  await Promise.all([...copy.querySelectorAll("image")].map(async image => {
    if (image.getAttribute("href").startsWith("data:")) return;
    const response = await fetch(image.getAttribute("href"));
    if (!response.ok) throw new Error("Не удалось открыть слой.");
    const blob = await response.blob();
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    image.setAttribute("href", url);
  }));
  const picture = new Image();
  picture.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 1800;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f4f0e8";
  ctx.fillRect(0, 0, 1200, 1800);
  ctx.drawImage(picture, 200, 0);
  return canvas.toDataURL("image/png");
}

export function FinalLooks({ selected, svg, onRestore, adjusting }) {
  const [looks, setLooks] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = looks.find(look => look.id === currentId);
  const complete = selected[0] && selected[1];

  const refresh = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    if (!response.ok) throw new Error("Не удалось получить комплекты.");
    setLooks(await response.json());
  }, []);

  useEffect(() => {
    refresh().catch(e => setError(e.message));
  }, [refresh]);

  const running = looks.some(look => look.running);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => refresh().catch(e => setError(e.message)), 3500);
    return () => clearInterval(timer);
  }, [running, refresh]);

  const generate = async id => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint + "/" + id + "/generate", {
        method: "POST", headers: { "X-Wardrobe": "analyze" },
      });
      if (!response.ok) throw new Error((await response.json()).error);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const save = async launch => {
    setBusy(true);
    setError("");
    try {
      const garmentIds = selected.filter(Boolean).map(item => item.id);
      const imageDataUrl = await snapshot(svg.current);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl, garmentIds, mode: "codex" }),
      });
      const result = await response.json();
      await refresh();
      if (!response.ok) throw new Error(result.error);
      setCurrentId(result.id);
      if (launch) await generate(result.id);
      setCompare(false);
    } catch (e) {
      setError(e.message || "Не удалось сохранить комплект.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="final-looks">
      <div className="final-actions">
        <button className="final-primary" disabled={!complete || adjusting || busy || running} onClick={() => save(true)}>
          {running ? "Terra создаёт образ…" : busy ? "Подготовка…" : "Сгенерировать образ"}
        </button>
        <button disabled={!complete || adjusting || busy} onClick={() => save(false)}>Сохранить</button>
        {!!looks.length && <button onClick={() => {
          setCurrentId((looks.find(look => look.running) || looks[0]).id);
          setCompare(false);
          setError("");
        }}>Образы · {looks.length}</button>}
      </div>
      <p>{!complete ? "Выберите верх и низ для финального образа." : disclosure}</p>
      {error && !active && <p role="alert">{error}</p>}
      {active && (
        <dialog className="look-dialog" ref={node => { if (node && !node.open) node.showModal(); }}
          onCancel={() => setCurrentId(null)} onClick={event => { if (event.target === event.currentTarget) setCurrentId(null); }}>
          <section>
            <header>
              <strong>{active.result ? "Финальный образ" : active.running ? "Terra создаёт образ…" : "Сохранённая примерка"}</strong>
              <button onClick={() => setCurrentId(null)} aria-label="Закрыть">×</button>
            </header>
            <img className="look-result" src={active.result && !compare ? active.result : active.preview} alt={active.names.join(", ")} />
            <p>{active.names.join(" · ")}</p>
            <p>{active.running ? "Можно закрыть окно. Готовый результат появится в разделе «Образы»." :
              active.result ? "Иллюстрация ИИ. Сверяйте посадку с исходными фото." : disclosure}</p>
            {(error || active.error) && <p role="alert">{error || active.error}</p>}
            <div className="final-actions">
              {active.result ? <button onClick={() => setCompare(!compare)}>{compare ? "К финалу" : "Сравнить с примеркой"}</button> :
                !active.running && <button className="final-primary" disabled={busy || running} onClick={() => generate(active.id)}>
                  {active.error ? "Повторить" : "Сгенерировать образ"}
                </button>}
              <button onClick={() => { onRestore(active.garmentIds); setCurrentId(null); }}>Выбрать вещи</button>
              {active.result && <a download="wardrobe.png" href={active.result}>Скачать</a>}
            </div>
            {looks.length > 1 && <div className="look-list">
              {looks.map(look => <button key={look.id} aria-pressed={look.id === currentId}
                onClick={() => { setCurrentId(look.id); setCompare(false); setError(""); }}>
                <img src={look.result || look.preview} alt={look.names.join(", ")} />
              </button>)}
            </div>}
          </section>
        </dialog>
      )}
    </div>
  );
}
