import { useEffect, useRef, useState } from "react";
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
  if (item.portrait) return "wardrobe-portrait-" + item.layer.image;
  return item.standard ? "wardrobe-standard-" + item.layer.image : "wardrobe-position-" + item.id;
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

function MannequinForm({ top, bottom, shoes, standard }) {
  return (
    <g fill="url(#porcelain)">
      <defs>
        <linearGradient id="porcelain">
          <stop stopColor="#c2baac" />
          <stop offset=".4" stopColor="#e4dfd5" />
          <stop offset="1" stopColor="#b9b1a5" />
        </linearGradient>
      </defs>
      {standard
        ? <path d="M179 79 L177 138 L143 176 L150 405 L250 405 L257 176 L223 138 L221 79Z" />
        : <path d="M171 76 Q170 109 165 120 L119 138 Q100 146 103 185 L133 282 L130 465 L270 465 L267 282 L297 185 Q300 146 281 138 L235 120 Q230 109 229 76Z" />}
      <path d="M159 52 Q156 9 200 8 Q244 9 241 52 Q235 103 200 111 Q165 103 159 52Z" />
      {[false, true].map(mirror => (
        <g key={String(mirror)} transform={mirror ? "translate(400 0) scale(-1 1)" : undefined}>
          {standard && (top
            ? <path d="M90 413 L107 413 L107 433 Q116 456 111 463 L105 454 Q108 482 99 489 Q86 485 85 457 L89 436Z" />
            : <path d="M106 199 L119 215 L111 317 L100 419 Q110 455 101 463 L96 452 Q98 484 89 489 Q74 477 76 442 L81 415 L78 307 L90 211Z" />)}
          {!top && !standard && <path d="M117 139 Q84 139 85 206 L71 307 L65 424 Q54 471 78 494 Q94 501 90 473 L97 451 L91 426 L111 322 L127 200Z" />}
          {!bottom && <path d="M128 360 Q100 417 122 568 L118 670 Q123 750 127 810 L148 810 L165 671 L183 550 L200 457 L201 360Z" />}
          {!shoes && <path d="M127 798 L147 798 Q158 838 145 855 Q99 883 80 863 Q75 852 127 798Z" />}
        </g>
      ))}
    </g>
  );
}

export function Mannequin({ items, initialId }) {
  const svg = useRef(null);
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    fetch("/api/import/config").then(r => r.json()).then(config => setPortrait(config.fittingFrontHash || config.fittingFront)).catch(() => {});
  }, []);
  const [originals, setOriginals] = useState(false);
  const eligible = items.filter(item => item.photoFit || item.standardFit).map(item => {
    const standard = (!originals || !item.photoFit) && Boolean(item.standardFit);
    const fitted = standard && portrait && item.standardFit.portrait?.front === portrait ? item.standardFit.portrait : null;
    return { ...item, fitted, portrait: portrait && !originals, standard, layer: fitted || (standard ? item.standardFit : item.photoFit) };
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
    if (selected[i].portrait) {
      const [x, y, h] = fit.placement || groups[i].placement;
      if (i === 0) {
        const offset = /рубашк|\bshirt\b/iu.test(selected[i].name) ? 18 : 31;
        return [x - 3, y + offset, Math.round(h * 1.035)];
      }
      if (i === 1) return [x - 3, y + 43, h];
      return fit.feet ? [200, 830, 66] : [200, 797, 102];
    }
    if (selected[i].standard) return fit.placement;
    // A shoe pair from a different pose has no common frame with the pants.
    if (i === 2 && fit.source !== selected[1]?.photoFit?.source) return groups[i].placement;
    return fit.placement || groups[i].placement;
  };
  const position = i => positions[positionKey(selected[i])] || placement(selected[i], defaultPosition(i));
  const widthOf = i => {
    const { layer, portrait, standard } = selected[i];
    const width = position(i)[2] * layer.box.width / layer.box.height;
    if (selected[i].fitted || !portrait || !standard || i === 2) return width;
    // Match the photographed wrist span and hip width, accounting for PNG padding.
    const span = i === 1 ? 186 : 277;
    return span * layer.box.width / layer.bounds.width * position(i)[2] / defaultPosition(i)[2];
  };
  const move = (i, value) => {
    const key = positionKey(selected[i]);
    setPositions(prev => ({ ...prev, [key]: value }));
    localStorage.setItem(key, JSON.stringify(value));
  };
  return (
    <section className="fitting" aria-label="Коллаж из фотографий">
      <div className={portrait && !originals ? "fit-stage portrait-stage" : "fit-stage"}>
        <svg ref={svg} viewBox="0 0 400 900" role="img" aria-label="Примерка выбранных вещей">
          {portrait && !originals ? (
            <image href="/api/import/fitting-front" x="-100" width="600" height="900" onError={() => setPortrait(false)} />
          ) : <>
          <ellipse cx="200" cy="872" rx="136" ry="13" fill="#4d4535" opacity=".09" />
          <MannequinForm standard={selected[0]?.standard} top={selected[0] && !selected[0].tags?.some(tag => /короткий рукав|short sleeve/iu.test(tag))} bottom={selected[1]} shoes={selected[2]} />
          </>}
          {[2, 1, 0].map(i => {
            if (!selected[i]) return null;
            const { image, source } = selected[i].layer;
            const [center, y, height] = position(i);
            const width = widthOf(i);
            const { feet, box } = selected[i].layer;
            if (i === 2 && selected[i].portrait && feet) {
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
        <h2>Собрать комплект</h2>
        {(portrait || eligible.some(item => item.standardFit)) && <div className="fit-switch fit-mode">
          <button aria-pressed={!originals} onClick={() => setOriginals(false)}>{portrait ? "На модели" : "Единый ракурс"}</button>
          <button aria-pressed={originals} onClick={() => setOriginals(true)}>Без модели</button>
        </div>}
        <p>{selected.some(item => item?.standard)
          ? "ИИ выровнял ракурс и восстановил скрытые участки. Сверяйте посадку с исходным фото."
          : "Вырезки из оригиналов. Масштаб и стыки приблизительные."}</p>
        <FinalLooks selected={selected} svg={svg} onRestore={ids => {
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
