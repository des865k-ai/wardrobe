import { useEffect, useRef, useState } from "react";
import { fitPortrait } from "./fit-contour.mjs";
import { FinalLooks } from "./FinalLooks.jsx";
import { ArrowCounterClockwise, SlidersHorizontal } from "@phosphor-icons/react";
import "./mannequin.css";

const groups = [
  { key: "upperbody", title: "Верх", placement: [200, 122, 324] },
  { key: "lowerbody", title: "Низ", placement: [200, 357, 451] },
  { key: "shoes", title: "Обувь", placement: [200, 782, 96] },
];

function slot(item) {
  return item.part === "wholebody_up" ? "upperbody" : item.part;
}

function positionKey(item) {
  return "wardrobe-portrait-" + item.layer.image;
}

function placement(item, value) {
  try {
    return JSON.parse(localStorage.getItem(positionKey(item))) || value;
  } catch {
    return value;
  }
}

// Estimate lateral anchors from the opaque fabric at the cuffs or shoe
// openings. Split a pair only if a clear gap runs through the whole image.
function useAnchors(item, shoes) {
  const src = item?.layer.image;
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 160;
      const context = canvas.getContext("2d");
      context.drawImage(img, 0, 0, 160, 160);
      const pixels = context.getImageData(0, 0, 160, 160).data;
      const empty = Array(160).fill(true);
      const band = [];
      for (let x = 0; x < 160; x++) {
        for (let y = 0; y < 160; y++) {
          if (pixels[(y * 160 + x) * 4 + 3] < 80) continue;
          if (shoes || y >= 144) empty[x] = false;
          if (shoes ? y <= 30 : y >= 144) band.push(x);
        }
      }
      const gap = empty.findIndex((clear, x) => clear && x > 60 && x < 100 && empty[x - 1] && empty[x + 1]);
      if (gap < 0) return;
      const centers = [band.filter(x => x < gap), band.filter(x => x > gap)]
        .map(xs => xs.length > 15 ? xs[Math.floor(xs.length / 2)] / 160 : null);
      if (centers.every(Boolean)) setResult({ src, gap: gap / 160, centers });
    };
    img.src = src;
    return () => { img.onload = null; };
  }, [src, shoes]);
  return src && result?.src === src ? result : null;
}

async function loadImage(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function usePortrait(portrait, layers) {
  const [result, setResult] = useState(null);
  const reference = useRef(null);
  const key = JSON.stringify([portrait, layers]);
  useEffect(() => {
    const [front, garments] = JSON.parse(key);
    if (!front) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (reference.current?.hash !== front) {
          reference.current = { hash: front, photo: loadImage("/api/import/fitting-front") };
        }
        const [photo, ...images] = await Promise.all([
          reference.current.photo,
          ...garments.map(item => loadImage(item.image)),
        ]);
        if (cancelled) return;
        const src = fitPortrait(photo, garments.map((item, i) => ({ ...item, image: images[i] })));
        setResult({ key, src });
      } catch {
        if (!cancelled) {
          reference.current = null;
          setResult({ key, error: true });
        }
      }
    }, 70);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key]);
  return result?.key === key ? result : null;
}

export function Mannequin({ items, initialId }) {
  const svg = useRef(null);
  const [portrait, setPortrait] = useState(null);
  useEffect(() => {
    fetch("/api/import/config").then(r => r.json()).then(config => setPortrait(config.fittingFrontHash || false)).catch(() => setPortrait(false));
  }, []);
  const eligible = items.filter(item => item.standardFit).map(item => {
    const fitted = portrait && item.standardFit.portrait?.front === portrait ? item.standardFit.portrait : null;
    return { ...item, fitted, layer: fitted || item.standardFit };
  });
  const [choices, setChoices] = useState(() => Object.fromEntries(groups.map(group => {
    const match = eligible.find(item => slot(item) === group.key && (initialId ? item.id === initialId : !item.fitConcern));
    return [group.key, match?.id];
  })));
  const [positions, setPositions] = useState({});
  const [editing, setEditing] = useState(null);
  const selected = groups.map(group => eligible.find(item => item.id === choices[group.key]));
  const cuffs = useAnchors(selected[1], false);
  const openings = useAnchors(selected[2], true);
  const defaultPosition = i => {
    const fit = selected[i].layer;
    if (selected[i].fitted) return fit.placement;
    const [, , h] = fit.placement || groups[i].placement;
    if (i === 2) return fit.feet ? [200, 830, 66] : [200, 797, 102];
    const { box, bounds } = fit;
    const factor = h / box.height;
    const center = 206 + (box.width / 2 - bounds.left - bounds.width / 2) * factor;
    const top = i === 1 ? 415 : 180;
    return [Math.round(center), Math.round(top - bounds.top * factor), h];
  };
  const position = i => positions[positionKey(selected[i])] || placement(selected[i], defaultPosition(i));
  const widthOf = i => {
    const { box } = selected[i].layer;
    return position(i)[2] * box.width / box.height;
  };
  const adapted = usePortrait(portrait, [0, 1].filter(i => selected[i]).map(i => {
    const [center, y, h] = position(i);
    const w = widthOf(i);
    return { image: selected[i].layer.image, x: center - w / 2, y, w, h, lower: i === 1 };
  }));
  const move = (i, value) => {
    const key = positionKey(selected[i]);
    setPositions(prev => ({ ...prev, [key]: value }));
    localStorage.setItem(key, JSON.stringify(value));
  };
  if (portrait === null) return <p className="status">Загрузка модели…</p>;
  if (!portrait) return <p className="status">Для примерки нужно подтверждённое фронтальное фото.</p>;
  return (
    <section className="fitting" aria-label="Примерка на модели">
      <div className="fit-stage portrait-stage">
        <svg ref={svg} viewBox="0 0 400 900" role="img" aria-label="Примерка выбранных вещей">
          {adapted?.src
            ? <image href={adapted.src} width="400" height="900" />
            : <image href="/api/import/fitting-front" x="-100" width="600" height="900" />}
          {[2, 1, 0].map(i => {
            if (!selected[i]) return null;
            const { image, source } = selected[i].layer;
            const [center, y, height] = position(i);
            const width = widthOf(i);
            const { feet, box } = selected[i].layer;
            if (i === 2 && feet) {
              // Foot centers on the 400 × 900 front portrait, independent of trouser cuffs.
              const span = height * 1.2;
              return feet.map((rect, side) => (
                <svg key={side} x={center + (side ? 71 : -66) - span / 2} y={y}
                  width={span} height={height} viewBox={rect.join(" ")} preserveAspectRatio="none" overflow="hidden">
                  <image href={image} width={box.width} height={box.height} />
                </svg>
              ));
            }
            if (i === 2 && cuffs && openings && (!source || source !== selected[1].layer.source)) {
              return openings.centers.map((anchor, side) => {
                const target = position(1)[0] + (cuffs.centers[side] - .5) * widthOf(1);
                const split = openings.gap * width;
                const offset = side ? split : 0;
                return (
                  <svg key={side} x={target + center - 200 - anchor * width + offset} y={y}
                    width={side ? width - split : split} height={height} overflow="hidden">
                    <image href={image} x={-offset} width={width} height={height} />
                  </svg>
                );
              });
            }
            return <image key={image} preserveAspectRatio="none" href={image} x={center - width / 2} y={y} width={width} height={height} />;
          })}
        </svg>
      </div>
      <div className="fit-layers">
        <h2>Примерка</h2>
        {adapted?.error && <p role="alert">Не удалось подогнать контур. Показано исходное фото модели.</p>}
        <FinalLooks adjusting={!adapted || adapted.error} selected={selected} svg={svg} onRestore={ids => {
          setChoices(Object.fromEntries(groups.map(group => [group.key, eligible.find(item => slot(item) === group.key && ids.includes(item.id))?.id])));
          setEditing(null);
        }} />
        {groups.map((group, i) => {
          const options = eligible.filter(item => slot(item) === group.key);
          if (!options.length) return null;
          const chosen = selected[i];
          const tags = chosen?.tags?.filter(tag => /^(посадка|fit):/iu.test(tag)).map(tag => tag.split(":").slice(1).join(":").trim());
          return (
            <section className="fit-group" key={group.key} aria-label={group.title}>
              <header>
                <h3>{group.title}</h3>
                <span>{chosen?.name || "Не выбрано"}</span>
                {chosen && <button aria-label={"Положение слоя " + group.title} aria-expanded={editing === i} onClick={() => setEditing(editing === i ? null : i)}><SlidersHorizontal size={19} /></button>}
              </header>
              <div className="fit-options">
                {options.map(item => (
                  <button key={item.id} aria-label={item.name} className={item.fitConcern ? "has-concern" : ""} title={item.name} aria-pressed={chosen === item}
                    onClick={() => setChoices(prev => ({ ...prev, [group.key]: chosen === item ? null : item.id }))}>
                    <img src={item.layer.image} alt="" />
                  </button>
                ))}
              </div>
              {chosen?.fitConcern && <p className="fit-warning">Вы отметили плохую посадку</p>}
              {!!tags?.length && <p>{tags.join(" · ")}</p>}
              {chosen && editing === i && (
                <div className="fit-controls">
                  {["По горизонтали", "По вертикали", "Размер"].map((name, j) => (
                    <label key={name}>{name}
                      <input type="range" min={[90, -20, 35][j]} max={[310, 865, 690][j]} value={position(i)[j]}
                        onChange={event => move(i, position(i).with(j, Number(event.target.value)))} />
                    </label>
                  ))}
                  <button onClick={() => move(i, defaultPosition(i))}><ArrowCounterClockwise /> Сбросить</button>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
