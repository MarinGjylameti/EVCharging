export function BrandMark() {
  return <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true" focusable="false">
    <use href="/greencharge.svg#mark"/>
  </svg>;
}

export function Brand({ light = false }: { light?: boolean }) {
  return <span className={`brand ${light ? "brand-light" : ""}`}>
    <span className="brand-icon"><BrandMark/></span>
    <span>green<span className="brand-weight">charge</span><small>CONNECTED ENERGY</small></span>
  </span>;
}
