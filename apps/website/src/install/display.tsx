export type Mood = 'asleep' | 'awake' | 'busy' | 'happy' | 'worried';

const ring = 2 * Math.PI * 204;
const eyes: Record<Mood, React.ReactNode> = {
  asleep: <path className="line" d="M108 214q38 30 76 0M256 214q38 30 76 0" />,
  happy: <path className="line" d="M108 226q38 -46 76 0M256 226q38 -46 76 0" />,
  awake: <Eyes lids="M98 200L190 197M250 197L342 200" />,
  busy: <Eyes lids="M98 200L190 197M250 197L342 200" />,
  worried: <Eyes lids="M98 208L190 188M250 188L342 208" />
};

function Eyes({ lids }: { lids: string }) {
  return (
    <>
      <path className="eye" d="M106 200a40 40 0 0 0 78 0ZM256 200a40 40 0 0 0 78 0Z" />
      <g className="pupils">
        <circle cx="152" cy="212" r="12" />
        <circle cx="302" cy="212" r="12" />
        <circle className="glint" cx="156" cy="208" r="3.5" />
        <circle className="glint" cx="306" cy="208" r="3.5" />
      </g>
      <path className="line lids" d={lids} />
    </>
  );
}

/** The round display itself. The light around it fills as the firmware goes in. */
export function Display({ mood, share }: { mood: Mood; share: number }) {
  return (
    <svg className="display" viewBox="0 0 440 440" data-mood={mood} aria-hidden="true">
      <circle className="case" cx="220" cy="220" r="218" />
      <circle className="track" cx="220" cy="220" r="204" />
      <circle
        className="light"
        cx="220"
        cy="220"
        r="204"
        strokeDasharray={ring}
        strokeDashoffset={ring * (1 - share)}
        transform="rotate(-90 220 220)"
      />
      <circle className="face" cx="220" cy="220" r="190" />
      <path className="line brow" d="M176 128q22 -24 44 2q22 -26 44 -2" />
      {eyes[mood]}
      <path className="nose" d="M207 252q13 -6 26 0q-4 14 -13 17q-9 -3 -13 -17Z" />
      <path className="line thin" d="M196 284q12 14 24 0q12 14 24 0" />
      <path className="line thin" d="M124 268l-44 -6M126 286l-40 16M316 268l44 -6M314 286l40 16" />
    </svg>
  );
}
