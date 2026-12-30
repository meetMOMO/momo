import { useState } from 'react';
import { X } from 'lucide-react';
import { Outline } from '../outline';
import type { Order } from './order';

export type Side = 'front' | 'back';
const sides: Record<Side, string> = { front: '正面', back: '背面' };

// A print that is still empty. The photo is picked or dropped right onto it.
export function Photo({
  side,
  subject,
  url,
  choose
}: {
  side: Side;
  subject: Order['subject'];
  url?: string;
  choose: (side: Side, file?: File) => void;
}) {
  const [over, setOver] = useState(false);
  const name = sides[side];
  return (
    <div className="photo" data-over={over || undefined}>
      <label
        onDragOver={event => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={event => {
          event.preventDefault();
          setOver(false);
          const [file] = event.dataTransfer.files;
          if (file) choose(side, file);
        }}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={event => {
            const [file] = event.target.files!;
            event.target.value = '';
            if (file) choose(side, file);
          }}
        />
        {url ? (
          <img src={url} alt={`${name}照片`} />
        ) : (
          <Outline of={side === 'back' && subject === 'cat' ? 'back' : subject} />
        )}
        <span className="hand">{url ? `换一张${name}照` : `选${name}照片`}</span>
      </label>
      {url && (
        <button type="button" aria-label={`移除${name}照片`} onClick={() => choose(side)}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}
