import type { Devices, ExternalService } from '@meetmomo/momo-contract';
import { spaced } from '@meetmomo/momo-wording';
import { serviceName } from './receivers.tsx';
import { devices as text } from './text.ts';
import { Field, Toggle, Words } from './ui.tsx';

// Who gets the recordings of a device. `undefined`: nobody outside of Momo.
export const outsideReceiver = ({ receiver }: Devices) =>
  receiver && receiver !== 'momo' ? spaced(serviceName(receiver as ExternalService)) : undefined;

// What the user agrees to before a device is linked, by its digits or over Bluetooth (MOMO-US-621, 627), and its name.
export type Consent = { name: string; understood: boolean };
export const noConsent: Consent = { name: '', understood: false };
export const complete = ({ name, understood }: Consent) => !!name.trim() && understood;
export function ConsentFields({
  state,
  value,
  onChange
}: {
  state: Devices;
  value: Consent;
  onChange: (value: Consent) => void;
}) {
  const { link } = text;
  return (
    <>
      <Field
        label={link.name}
        value={value.name}
        onChangeText={name => onChange({ ...value, name })}
        placeholder={link.namePlaceholder}
        maxLength={40}
      />
      {link.terms(outsideReceiver(state)).map(term => (
        <Words key={term}>· {term}</Words>
      ))}
      <Toggle label={link.agree} value={value.understood} onChange={understood => onChange({ ...value, understood })} />
    </>
  );
}
