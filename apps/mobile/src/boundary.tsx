import { Component, type ReactNode } from 'react';
import { noteCrash } from './app.ts';
import { own } from './text.ts';
import { Button, Page, Words } from './ui.tsx';

export const Broken = ({ retry, bare }: { retry: () => void; bare?: boolean }) => (
  <Page bare={bare}>
    <Words kind="title">{own.broken.title}</Words>
    <Words>{own.broken.text}</Words>
    <Button label={own.retry} onPress={retry} />
  </Page>
);

// A page that cannot be drawn says so, and the rest of the app goes on (MOMO-US-614). Without this React Native closes
// the app, and does it past the handler in app.ts, so nobody would hear of it.
export class Boundary extends Component<{ children: ReactNode; bare: boolean }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override componentDidCatch(error: unknown) {
    noteCrash(error);
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return <Broken bare={this.props.bare} retry={() => this.setState({ broken: false })} />;
  }
}
