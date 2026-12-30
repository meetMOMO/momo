import { useEffect, useRef, type ReactNode } from 'react';

// Everything drawn by hand on this site comes from the same pencil: one weight, round ends, drawn once when it is seen.
export function Pencil({ className, box, children }: { className: string; box: string; children: ReactNode }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        svg.current!.dataset.drawn = '';
        watch.disconnect();
      },
      { threshold: 0.6 }
    );
    watch.observe(svg.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <svg ref={svg} className={`pencil ${className}`} viewBox={box} fill="none" aria-hidden="true">
      {children}
    </svg>
  );
}

// From the words to the mouth.
export const Stroke = () => (
  <Pencil className="stroke" box="0 0 160 64">
    <path pathLength="1" d="M157 6C131 3 108 11 88 24 64 40 38 53 4 55" />
  </Pencil>
);

// How large the screens are. In the coordinates of the pictures. The other one is measured across, right over its face.
export function Measure({ of, inches }: { of: 'round' | 'wide'; inches: string }) {
  return (
    <Pencil className="measure" box="0 0 1000 1000">
      {of === 'round' ? (
        <>
          <path pathLength="1" d="M742 211C764 209 786 211 811 210" />
          <path pathLength="1" d="M748 523C770 521 790 523 813 522" />
          <path pathLength="1" d="M790 216C794 300 788 420 791 517" />
          <text x="812" y="386">
            {inches}″
          </text>
        </>
      ) : (
        <>
          <path pathLength="1" d="M419 253C510 334 620 422 716 503" />
          <path pathLength="1" d="M716 503C742 526 764 541 797 545" />
          <text x="810" y="560">
            {inches}″
          </text>
          <text x="810" y="612" className="note">
            别画脸上。
          </text>
        </>
      )}
    </Pencil>
  );
}

// Round the frame that was picked, twice, the way one does it on a contact sheet.
export const Ring = () => (
  <Pencil className="ring" box="0 0 200 200">
    <path
      pathLength="1"
      d="M58 24C105 4 172 18 188 74 202 128 160 186 98 187 44 187 6 146 11 90 16 42 62 10 118 13 158 16 184 40 191 70"
    />
  </Pencil>
);
