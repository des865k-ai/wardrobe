import { useEffect, useState } from "react";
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

function placement(item, value) {
  try {
    return JSON.parse(localStorage.getItem("wardrobe-position-" + item.id)) || value;
  } catch {
    return value;
  }
}

// Estimate lateral anchors from the opaque fabric at the cuffs or shoe
// openings. Split a pair only if a clear gap runs through the whole image.
function useAnchors(item, shoes) {
  const src = item?.photoFit.image;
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

function MannequinForm({ top, bottom, shoes }) {
  return (
    <g fill="url(#porcelain)">
      <defs>
        <linearGradient id="porcelain">
          <stop stopColor="#c2baac" />
          <stop offset=".4" stopColor="#e4dfd5" />
          <stop offset="1" stopColor="#b9b1a5" />
        </linearGradient>
      </defs>
      <path d="M171 76 Q170 109 165 120 L119 138 Q100 146 103 185 L133 282 L130 465 L270 465 L267 282 L297 185 Q300 146 281 138 L235 120 Q230 109 229 76Z" />
      <path d="M159 52 Q156 9 200 8 Q244 9 241 52 Q235 103 200 111 Q165 103 159 52Z" />
      {[false, true].map(mirror => (
        <g key={String(mirror)} transform={mirror ? "translate(400 0) scale(-1 1)" : undefined}>
          {!top && <path d="M117 139 Q84 139 85 206 L71 307 L65 424 Q54 471 78 494 Q94 501 90 473 L97 451 L91 426 L111 322 L127 200Z" />}
          {!bottom && <path d="M128 360 Q100 417 122 568 L118 670 Q123 750 127 810 L148 810 L165 671 L183 550 L200 457 L201 360Z" />}
          {!shoes && <path d="M127 798 L147 798 Q158 838 145 855 Q99 883 80 863 Q75 852 127 798Z" />}
        </g>
      ))}
    </g>
  );
}

export function Mannequin({ items, initialId }) {
  const eligible = items.filter(item => item.photoFit);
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
    const fit = selected[i].photoFit;
    // A shoe pair from a different pose has no common frame with the pants.
    if (i === 2 && fit.source !== selected[1]?.photoFit.source) return groups[i].placement;
    return fit.placement || groups[i].placement;
  };
  const position = i => positions[selected[i].id] || placement(selected[i], defaultPosition(i));
  const widthOf = i => position(i)[2] * selected[i].photoFit.box.width / selected[i].photoFit.box.height;
  const move = (i, value) => {
    const id = selected[i].id;
    setPositions(prev => ({ ...prev, [id]: value }));
    localStorage.setItem("wardrobe-position-" + id, JSON.stringify(value));
  };
  return (
    <section className="fitting" aria-label="Коллаж из фотографий">
      <div className="fit-stage">
        <svg viewBox="0 0 400 900" role="img" aria-label="Манекен с выбранными вещами">
          <ellipse cx="200" cy="872" rx="136" ry="13" fill="#4d4535" opacity=".09" />
          <MannequinForm top={selected[0] && !selected[0].tags?.some(tag => /короткий рукав|short sleeve/iu.test(tag))} bottom={selected[1]} shoes={selected[2]} />
          {[2, 1, 0].map(i => {
            if (!selected[i]) return null;
            const { image, source } = selected[i].photoFit;
            const [center, y, height] = position(i);
            const width = widthOf(i);
            if (i === 2 && cuffs && openings && source !== selected[1].photoFit.source) {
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
            return <image key={image} href={image} x={center - width / 2} y={y} width={width} height={height} />;
          })}
        </svg>
      </div>
      <div className="fit-layers">
        <h2>Собрать комплект</h2>
        <p>Коллаж из фотографий. Складки и длина видны как на снимке. Масштаб и стыки приблизительные, закрытые участки пропущены.</p>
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
                    <img src={item.photoFit.image} alt="" />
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
