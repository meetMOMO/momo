import { Pencil } from './pencil';

// Who could sit there: drawn with the same pencil. Also the places for the two photos on the page for custom orders.
export const outlines = ['cat', 'dog', 'person'] as const;
type Drawing = (typeof outlines)[number] | 'other' | 'back';
const body =
  'M128 296C98 336 84 384 88 432 90 462 108 474 140 474L292 474C322 474 340 462 342 432 346 386 332 336 304 298';
const legs = ['M186 474C181 446 182 424 188 404', 'M244 474C249 446 248 424 242 404'];
const cat =
  'M66 168C58 122 58 72 72 28 76 18 84 18 92 26 114 48 132 70 146 92 192 80 240 80 286 92 298 68 316 46 340 26 348 19 356 21 359 31 370 74 370 124 363 168 384 240 330 306 215 308 102 306 46 240 66 168Z';
const lines: Record<Drawing, string[]> = {
  cat: [cat, body, ...legs, 'M338 446C388 458 418 424 406 384 398 362 374 366 374 386'],
  dog: [
    'M104 96C158 62 272 62 326 96 372 132 384 210 348 262 314 312 116 312 82 262 46 210 58 132 104 96Z',
    'M106 94C66 72 30 92 24 146 18 202 34 246 62 248 86 248 92 218 88 178',
    'M324 94C364 72 400 92 406 146 412 202 396 246 368 248 344 248 338 218 342 178',
    body,
    ...legs,
    'M340 436C376 424 394 394 388 360'
  ],
  person: [
    'M215 66C316 66 366 124 358 196 350 268 290 308 215 308 140 308 80 268 72 196 64 124 114 66 215 66Z',
    'M72 192C138 188 186 156 208 108 238 158 294 188 358 190',
    'M178 68C156 34 182 8 216 8 250 8 274 34 252 68',
    body,
    'M124 322C140 372 176 394 215 394 254 394 290 372 306 322'
  ],
  // Nobody knows yet what it is.
  other: [
    'M215 78C322 78 374 132 366 198 358 268 296 306 215 306 134 306 72 268 64 198 56 132 108 78 215 78Z',
    'M178 80C172 54 158 36 138 28',
    'M252 80C258 54 272 36 292 28',
    'M138 28C124 20 112 32 120 44 128 54 142 44 138 28Z',
    'M292 28C306 20 318 32 310 44 302 54 288 44 292 28Z',
    body,
    ...legs
  ],
  back: [cat, body, 'M215 104V148M180 110V142M250 110V142', 'M232 452C266 420 322 434 362 426 400 416 408 382 384 370']
};
export function Outline({ of, label }: { of: Drawing; label?: string }) {
  return (
    <Pencil className="outline" box="10 0 412 482">
      {lines[of].map(d => (
        <path key={d} pathLength="1" d={d} />
      ))}
      {of !== 'back' && label && (
        <text x="215" y="206" textAnchor="middle">
          {label}
        </text>
      )}
    </Pencil>
  );
}
