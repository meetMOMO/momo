import type { ReactNode } from 'react';

// One of a few. What is chosen lies in the sun.
export function Choice<Id extends string>({
  look,
  legend,
  titled,
  list,
  value,
  choose,
  show
}: {
  look: 'drawing' | 'row' | 'line' | 'word';
  legend: string;
  // The legend is seen, not only heard.
  titled?: boolean;
  list: readonly { id: Id; name: string; about?: string }[];
  value: Id;
  choose: (id: Id) => void;
  show?: (id: Id) => ReactNode;
}) {
  return (
    <fieldset className="choice" data-look={look}>
      <legend className={titled ? undefined : 'sr-only'}>{legend}</legend>
      {list.map(({ id, name, about }) => (
        <label key={id}>
          <input type="radio" name={legend} checked={id === value} onChange={() => choose(id)} />
          {show?.(id)}
          <b>{name}</b>
          {about && <small>{about}</small>}
        </label>
      ))}
    </fieldset>
  );
}
