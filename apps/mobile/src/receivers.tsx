import { serviceNames } from '@meetmomo/momo-wording';
import type { Channels, ExternalService } from '@meetmomo/momo-contract';
import { language, own } from './text.ts';
import { Card, Words } from './ui.tsx';

// Which outside services receive what, as the server says right now (MOMO-US-613). The operator can change them.
export const serviceName = (service: ExternalService) =>
  serviceNames[language][service] ?? serviceNames[language].external;
export function Receivers({ replyService, inputReceiver, speechService }: Channels['available']) {
  const lines = [
    replyService && own.receivers.reply(serviceName(replyService)),
    inputReceiver && own.receivers.input(serviceName(inputReceiver)),
    speechService && own.receivers.speech(serviceName(speechService))
  ].filter(line => !!line);
  if (!lines.length) return null;
  return (
    <Card>
      <Words kind="heading">{own.receivers.title}</Words>
      {lines.map(line => (
        <Words key={line as string}>{line}</Words>
      ))}
      <Words kind="note">{own.receivers.more}</Words>
    </Card>
  );
}
