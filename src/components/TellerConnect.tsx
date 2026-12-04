/** Teller Connect (Teller's official JS widget) inside a WebView. The access token goes straight to the bank function. */
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

export type ConnectMessage =
  | { type: 'success'; accessToken: string; enrollmentId: string; institutionName: string }
  | { type: 'exit' }
  | { type: 'failure'; message: string };

type Options = { applicationId: string; environment: string; enrollmentId?: string };

/** Settings go in as JSON with `<` escaped, so nothing in them can close the script tag. */
export function buildConnectHtml(o: Options): string {
  const setup = JSON.stringify({
    applicationId: o.applicationId, environment: o.environment, products: ['transactions'], selectAccount: 'multiple',
    ...(o.enrollmentId ? { enrollmentId: o.enrollmentId } : {}),
  }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<script src="https://cdn.teller.io/connect/connect.js"></script>
<script>
  var send = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var opts = ${setup};
  opts.onSuccess = function (e) {
    send({ type: 'success', accessToken: e.accessToken, enrollmentId: e.enrollment.id, institutionName: e.enrollment.institution.name });
  };
  opts.onExit = function () { send({ type: 'exit' }); };
  opts.onFailure = function (f) { send({ type: 'failure', message: (f && f.message) || 'Teller Connect failed' }); };
  TellerConnect.setup(opts).open();
</script></body></html>`;
}

const PAGE_ORIGIN = 'https://teller.io';
const isTellerPage = (url: string | undefined) => {
  try { return !!url && new URL(url).origin === PAGE_ORIGIN; } catch { return false; }
};

const str = (v: unknown) => typeof v === 'string' && v.length > 0;

/** Accepts only the three message shapes the page sends; anything else is ignored. */
export function parseConnectMessage(data: string): ConnectMessage | null {
  let m: any;
  try { m = JSON.parse(data); } catch { return null; }
  if (m?.type === 'success' && str(m.accessToken) && str(m.enrollmentId) && str(m.institutionName)) {
    return { type: 'success', accessToken: m.accessToken, enrollmentId: m.enrollmentId, institutionName: m.institutionName };
  }
  if (m?.type === 'exit') return { type: 'exit' };
  if (m?.type === 'failure') return { type: 'failure', message: str(m.message) ? m.message : 'Teller Connect failed' };
  return null;
}

export function TellerConnect({ onMessage: handle, ...o }: Options & { onMessage: (m: ConnectMessage) => void }) {
  return (
    <WebView
      accessibilityLabel="Teller Connect"
      originWhitelist={['https://*']}
      source={{ html: buildConnectHtml(o), baseUrl: PAGE_ORIGIN }}
      onMessage={(e: WebViewMessageEvent): void => {
        // Only the Teller page we loaded may report a connection, never a page it navigated to.
        if (!isTellerPage(e.nativeEvent.url)) return;
        const m = parseConnectMessage(e.nativeEvent.data);
        if (m) handle(m);
      }}
      javaScriptEnabled
      incognito
    />
  );
}
