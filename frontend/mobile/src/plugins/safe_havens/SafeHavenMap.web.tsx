// Web map: the same Leaflet page in a sandboxed <iframe srcDoc>, updated with postMessage.
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { MAP_HTML, type MapMessage, type MapState } from './mapPage';

export function SafeHavenMap({ state, onOffline }: { state: MapState; onOffline?: () => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const ready = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const win = frame.current?.contentWindow;
      if (!win || e.source !== win) return;
      const data = e.data as { source?: string; msg?: MapMessage } | null;
      if (data?.source !== 'ss-map' || !data.msg) return;
      if (data.msg.type === 'ready') {
        ready.current = true;
        win.postMessage(latest.current, '*');
      } else if (data.msg.type === 'offline') {
        onOffline?.();
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onOffline]);

  useEffect(() => {
    if (ready.current) frame.current?.contentWindow?.postMessage(state, '*');
  }, [state]);

  return (
    <View className="flex-1">
      <iframe
        ref={frame}
        srcDoc={MAP_HTML}
        title="Map of nearby safe places"
        sandbox="allow-scripts"
        style={{
          border: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
          background: state.colors.canvas,
        }}
      />
    </View>
  );
}
