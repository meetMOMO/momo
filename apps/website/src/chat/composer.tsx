import { useId, useState } from 'react';
import { SendMark } from '../marks';
import { useMomo } from './momo-context';

export function Composer({ autoFocus }: { autoFocus?: boolean }) {
  const { send, listen, doing } = useMomo();
  const [text, setText] = useState('');
  const id = useId();
  return (
    <form
      className="composer"
      data-chat
      onSubmit={event => {
        event.preventDefault();
        if (!text.trim() || doing === 'think') return;
        send(text);
        setText('');
        listen(false);
      }}
    >
      <label className="sr-only" htmlFor={id}>
        和 MOMO 说句话
      </label>
      <input
        id={id}
        value={text}
        maxLength={200}
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder="和 MOMO 说句话"
        enterKeyHint="send"
        onChange={event => {
          setText(event.target.value);
          listen(!!event.target.value);
        }}
        onBlur={() => listen(false)}
      />
      <button type="submit" aria-label="发送" disabled={!text.trim()}>
        <SendMark />
      </button>
    </form>
  );
}
