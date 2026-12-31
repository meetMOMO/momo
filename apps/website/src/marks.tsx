// The black wordmark from the base of the product. As a drawing, so that it can turn light at night.
const cat = 'ZM379 56L372 105Q370 124 365 143A82 82 0 0 0 515 143Q510 124 508 105L501 56Q440 101 379 56Z';
export function Wordmark() {
  return (
    <svg viewBox="0 0 1174 248" fill="currentColor" aria-hidden="true">
      <path
        d="M31 213V36L134 153L237 36V213M641 213V36L744 153L847 36V213"
        fill="none"
        stroke="currentColor"
        strokeWidth="56"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        fillRule="evenodd"
        d={`M440 3a121 121 0 0 1 0 242a121 121 0 0 1 0-242${cat}M1050 3a121 121 0 0 1 0 242a121 121 0 0 1 0-242ZM989 56L982 105Q980 124 975 143A82 82 0 0 0 1125 143Q1120 124 1118 105L1111 56Q1050 101 989 56Z`}
      />
    </svg>
  );
}
// Its O, the hole of which is the head of a cat. With an arrow in it: say it to the cat.
export function SendMark() {
  return (
    <svg viewBox="316 0 248 248" aria-hidden="true">
      <path fill="#221c1f" fillRule="evenodd" d={`M440 3a121 121 0 0 1 0 242a121 121 0 0 1 0-242${cat}`} />
      <path
        className="send-arrow"
        d="M440 190V122M412 148l28-28 28 28"
        fill="none"
        stroke="#221c1f"
        strokeWidth="17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
