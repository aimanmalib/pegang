// Base App / Farcaster mini app (J2g, ADR 0057): when the API says the mini app is on (/api/meta miniapp, flags.json), load the
// mini app SDK in its own chunk and tell the host the page is ready, which hides its splash screen. Outside a mini app host
// isInMiniApp() is false and nothing else happens; with the flag off the SDK is never loaded.
let started = false;

export function miniappReady(on: boolean | undefined): void {
  if (!on || started) return;
  started = true;
  void import("@farcaster/miniapp-sdk")
    .then(async ({ sdk }) => {
      if (await sdk.isInMiniApp()) await sdk.actions.ready();
    })
    .catch(() => undefined);
}
