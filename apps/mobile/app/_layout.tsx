import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, useColorScheme, View } from 'react-native';
import {
  active,
  askNotice,
  codeKept,
  hasPassword,
  noteCrash,
  open,
  platform,
  rested,
  useApp,
  withWatch
} from '../src/app.ts';
import { access, fill, own, protection } from '../src/text.ts';
import { Boundary, Broken } from '../src/boundary.tsx';
import { CodeCard, CodeMissed } from '../src/recovery.tsx';
import { Button, Page, Standing, useColors, Words } from '../src/ui.tsx';

void SplashScreen.preventAutoHideAsync();

// For what is around the pages. Each page has one of its own below.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => noteCrash(error), [error]);
  return <Broken bare retry={() => void retry()} />;
}

// The way in (MOMO-US-611): which pages there are depends on whether someone is logged in.
export default function Layout() {
  const app = useApp();
  const { stage, rest, recoveryCode } = app;
  const colors = useColors();
  const scheme = useColorScheme();
  useEffect(() => {
    void open().finally(() => SplashScreen.hideAsync());
    // The list of open apps shows no conversation. Android can only do that together with refusing screenshots.
    void (
      platform === 'ios' ? ScreenCapture.enableAppSwitcherProtectionAsync(1) : ScreenCapture.preventScreenCaptureAsync()
    ).catch(() => {});
    const timer = setInterval(() => AppState.currentState === 'active' && void active(), 60_000);
    // Staff may have been let in or shut out while the app was away (MOMO-US-503).
    const back = AppState.addEventListener('change', state => state === 'active' && void askNotice());
    return () => {
      clearInterval(timer);
      back.remove();
    };
  }, []);
  if (stage === 'opening') return null;
  if (stage === 'outdated')
    return (
      <Page bare>
        <Words kind="title">{own.outdated.title}</Words>
        <Words>{own.outdated.text}</Words>
      </Page>
    );
  // Shown this once after a first login, before anything else (MOMO-US-509).
  if (stage === 'signed_in' && recoveryCode) return <CodeCard bare code={recoveryCode} done={codeKept} />;
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.page }}
      // Only noticed, never taken: whatever was touched still gets it.
      onStartShouldSetResponderCapture={() => (void active(), false)}
    >
      <StatusBar style="auto" />
      <Stack
        screenLayout={({ children, options }) => <Boundary bare={options.headerShown === false}>{children}</Boundary>}
        screenOptions={{
          // Until a page says its own, never the name of its file.
          title: '',
          headerStyle: { backgroundColor: colors.surface },
          // The router takes the light look unless told. That left pale buttons in a dark title bar.
          headerUserInterfaceStyle: scheme === 'dark' ? 'dark' : 'light',
          headerTintColor: colors.accent,
          headerTitleStyle: { color: colors.ink },
          headerBackTitle: own.back,
          contentStyle: { backgroundColor: colors.page }
        }}
      >
        <Stack.Protected guard={stage === 'signed_out'}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="signup" />
          <Stack.Screen name="recover" options={{ title: access.recover.title }} />
        </Stack.Protected>
        <Stack.Protected guard={stage === 'deleted'}>
          <Stack.Screen name="deleted" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={stage === 'signed_in'}>
          <Stack.Screen name="index" />
          <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="chat/[id]" />
          <Stack.Screen name="call/[id]" options={{ presentation: 'fullScreenModal', headerShown: false }} />
          <Stack.Screen name="settings/index" />
          <Stack.Screen name="settings/momo" />
          <Stack.Screen name="settings/voice" />
          <Stack.Screen name="settings/memory" />
          <Stack.Screen name="settings/devices" />
          <Stack.Screen name="settings/display" />
          <Stack.Screen name="settings/contact" />
          <Stack.Screen name="settings/help" />
        </Stack.Protected>
        <Stack.Protected guard={stage === 'signed_in' && withWatch}>
          <Stack.Screen name="settings/watch" />
        </Stack.Protected>
        <Stack.Protected guard={stage === 'signed_in' && hasPassword(app)}>
          <Stack.Screen name="settings/password" />
          <Stack.Screen name="settings/recovery" />
        </Stack.Protected>
      </Stack>
      {rest && stage === 'signed_in' && (
        <Standing>
          <Words>{fill(protection.rest.text, { hours: rest })}</Words>
          <Button kind="plain" label={protection.rest.dismiss} onPress={rested} />
        </Standing>
      )}
      <CodeMissed />
    </View>
  );
}
