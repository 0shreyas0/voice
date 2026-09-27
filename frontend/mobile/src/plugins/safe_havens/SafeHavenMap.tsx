// Native map: react-native-webview hosting the Leaflet page. The page loads once; updates are injected.
// The map is a glanceable, non-interactive card (touches pass through to the scrolling hub).
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { MAP_HTML, type MapMessage, type MapState } from './mapPage';

const SOURCE = { html: MAP_HTML };
const inject = (s: MapState) => `window.ssUpdate(${JSON.stringify(s)}); true;`;

export function SafeHavenMap({ state, onOffline }: { state: MapState; onOffline?: () => void }) {
  const ref = useRef<WebView>(null);
  const ready = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    if (ready.current) ref.current?.injectJavaScript(inject(state));
  }, [state]);

  function onMessage(e: WebViewMessageEvent) {
    let msg: MapMessage;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      ready.current = true;
      ref.current?.injectJavaScript(inject(latest.current));
    } else if (msg.type === 'offline') {
      onOffline?.();
    }
  }

  return (
    <View className="flex-1" pointerEvents="none" accessible accessibilityLabel="Map of nearby safe places">
      <WebView
        ref={ref}
        source={SOURCE}
        originWhitelist={['*']}
        onMessage={onMessage}
        scrollEnabled={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        applicationNameForUserAgent="SilentSignal/1.0"
        style={{ flex: 1, backgroundColor: state.colors.canvas }}
      />
    </View>
  );
}
