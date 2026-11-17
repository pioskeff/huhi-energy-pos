export function Brand() {
  return <div className="brand" aria-label="HUHI Energy">
    <svg className="brand-mark" viewBox="0 0 48 48" role="img" aria-hidden="true">
      <path d="M7 29a18 18 0 1 1 34 0" fill="none" stroke="#7AC143" strokeWidth="5" strokeLinecap="round" />
      <path d="M24 7c2 8-7 11-7 19a7 7 0 0 0 14 0c0-4-2-7-4-10 0 5-4 5-3 10-5-4-3-10 0-19Z" fill="#E31E24" />
      <path d="M6 35h36" stroke="#E2E8F0" strokeWidth="2" strokeLinecap="round" />
    </svg>
    <div className="brand-name">HUHI<span>Energy</span></div>
  </div>;
}
