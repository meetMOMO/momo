import { useEffect } from 'react';
import { BackHandler } from 'react-native';
import { access } from './text.ts';
import { Button, Card, Page, Words } from './ui.tsx';

/**
 * While `on`, no way leads back from a page: neither the button, nor the swipe, nor Android's back. Returns the options
 * of the page.
 */
export function useStay(on: boolean) {
  // On Android the options alone do not stop the way back.
  useEffect(() => {
    if (!on) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => listener.remove();
  }, [on]);
  // Not `true`: that would draw the button in another way than before.
  return { headerBackVisible: on ? false : undefined, gestureEnabled: !on };
}

// The one time a recovery code is on the screen (MOMO-US-509). The app keeps it nowhere.
export function CodeCard({ code, done, bare }: { code: string; done: () => void; bare?: boolean }) {
  const { code: text } = access;
  // Only the button below leads on.
  useStay(true);
  return (
    <Page bare={bare}>
      <Words kind="title">{text.title}</Words>
      <Card>
        <Words kind="note">{text.label}</Words>
        <Words kind="heading" selectable>
          {code}
        </Words>
      </Card>
      {text.lines.map(line => (
        <Words key={line}>{line}</Words>
      ))}
      <Button label={text.kept} onPress={done} />
    </Page>
  );
}
