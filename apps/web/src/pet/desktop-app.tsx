import { useEffect, useState } from 'react';
import { CircleHelp, Copy, Download, X } from 'lucide-react';
import { petPath } from '../chat-api';
import type { UiLanguage } from '../i18n';
import { Modal, notify } from '../overlays';
import { petCopy } from './copy';

// The window for the desktop (MOMO-US-608, apps/desktop), from the same server as the page. A release builds it into the
// server's image, see scripts/server-image.mjs.
const installer = '/download/Momo.dmg';

export function DesktopApp({ language }: { language: UiLanguage }) {
  const [help, setHelp] = useState(false);
  // Not every build carries it. A link that leads nowhere is worse than none.
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => {
    let gone = false;
    fetch(installer, { method: 'HEAD', cache: 'no-store' })
      .then(({ ok }) => !gone && setOffered(ok))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  const text = petCopy[language].desktop;
  // What the app asks for on its first start, see apps/desktop/src-tauri/src/address.rs.
  const address = location.origin + petPath.replace(/\/pet$/, '');
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      notify.done(text.copied);
    } catch {
      notify.failed(text.copyFailed);
    }
  }
  return (
    <div className="pet-app">
      <nav aria-label={text.title}>
        {offered && (
          <a href={installer} download aria-label={text.download} title={text.download}>
            <Download size={16} aria-hidden />
            <span>{text.download}</span>
          </a>
        )}
        <button type="button" aria-label={text.help} title={text.help} onClick={() => setHelp(true)}>
          <CircleHelp size={16} aria-hidden />
          <span>{text.help}</span>
        </button>
      </nav>
      {help && (
        <Modal className="pet-help" aria-labelledby="pet-help-title" light close={() => setHelp(false)}>
          <header>
            <h2 id="pet-help-title">{text.title}</h2>
            <button type="button" aria-label={text.close} onClick={() => setHelp(false)}>
              <X size={17} />
            </button>
          </header>
          <p>{text.intro}</p>
          <ol>
            <li>{text.install}</li>
            <li>{text.allow}</li>
            <li>
              {text.address}
              <span className="pet-address">
                <code>{address}</code>
                <button type="button" aria-label={text.copyAddress} title={text.copyAddress} onClick={copy}>
                  <Copy size={15} />
                </button>
              </span>
            </li>
            <li>{text.signIn}</li>
          </ol>
          <p>{text.using}</p>
          <p>{text.offline}</p>
          <p>{text.microphone}</p>
          {offered && (
            <a className="pet-get" href={installer} download>
              <Download size={16} aria-hidden />
              {text.download}
            </a>
          )}
          {offered === false && <p role="status">{text.missing}</p>}
        </Modal>
      )}
    </div>
  );
}
