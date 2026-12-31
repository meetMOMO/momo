import { forgetReceipt, useApp } from '../src/app.ts';
import { Progress } from '../src/progress.tsx';
import { own } from '../src/text.ts';
import { Button, Page, Words } from '../src/ui.tsx';

export default function Deleted() {
  const { receipt } = useApp();
  return (
    <Page bare>
      <Words kind="title">{own.deleted.title}</Words>
      <Words>{own.deleted.text}</Words>
      {receipt?.apple === 'by_hand' && <Words>{own.apple.byHand}</Words>}
      {receipt && <Progress receipt={receipt} />}
      <Button kind="plain" label={own.deleted.again} onPress={() => void forgetReceipt()} />
    </Page>
  );
}
