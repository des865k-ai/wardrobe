function icon(shape) {
  return function Icon({ size = 18, weight = "regular", ...props }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth={weight === "bold" ? 2.4 : weight === "light" ? 1.3 : 1.75}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {shape}
      </svg>
    );
  };
}

export const Plus = icon(<path d="M12 4v16M4 12h16" />);
export const X = icon(<path d="M5 5l14 14M19 5 5 19" />);
export const Check = icon(<path d="m4 12 5 5L20 6" />);
export const Trash = icon(<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />);
export const MagnifyingGlass = icon(<><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></>);
export const CoatHanger = icon(<path d="M9.5 6a2.5 2.5 0 1 1 3.6 2.25Q12 8.8 12 10L2 17q-1.5 1.5.5 1.5h19q2 0 .5-1.5L12 10" />);
export const ArrowCounterClockwise = icon(<path d="M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7" />);
export const SlidersHorizontal = icon(<>
  <path d="M2 7h4m4 0h12M2 17h12m4 0h4" />
  <circle cx="8" cy="7" r="2" /><circle cx="16" cy="17" r="2" />
</>);
export const UploadSimple = icon(<path d="M12 16V3m-6 6 6-6 6 6M3 16v5h18v-5" />);
export const Play = icon(<path d="M6 3v18l14-9Z" />);
