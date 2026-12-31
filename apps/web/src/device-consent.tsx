import type { ReactNode } from 'react';
import type { Devices, ExternalService } from '@meetmomo/momo-contract';
import { devicesCopy } from './devices-copy';
import { serviceNames, spaced, type UiLanguage } from './i18n';

// Who hears a device, when that is not Momo itself.
export const outsideReceiver = (language: UiLanguage, receiver?: string) =>
  receiver && receiver !== 'momo' ? spaced(serviceNames[language][receiver as ExternalService] ?? receiver) : undefined;

// The part of a form that every device needs before it is linked, by six digits (MOMO-US-621) or over Bluetooth
// (MOMO-US-627): a name, and that the user knows who hears it. `children` come first.
export function DeviceConsent({
  devices,
  language,
  busy,
  linking = busy,
  error,
  submit,
  children
}: {
  devices: Devices;
  language: UiLanguage;
  busy: boolean;
  // Without it, whatever goes on is the linking.
  linking?: boolean;
  error?: string;
  submit: string;
  children?: ReactNode;
}) {
  const text = devicesCopy[language].link;
  return (
    <fieldset disabled={busy}>
      {devices.trial && <p className="agent-alert">{text.trial}</p>}
      {children}
      <label className="agent-field">
        {text.name}
        <input name="name" required maxLength={40} placeholder={text.namePlaceholder} />
      </label>
      <ul className="device-terms">
        {text.terms(outsideReceiver(language, devices.receiver)).map(term => (
          <li key={term}>{term}</li>
        ))}
      </ul>
      {/* Somebody else would hear it now, so what was agreed to before does not count. */}
      <label className="device-switch" key={devices.receiver}>
        <input type="checkbox" required />
        <span>{text.agree}</span>
      </label>
      {error && (
        <p className="agent-alert" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary">{linking ? text.linking : submit}</button>
    </fieldset>
  );
}
