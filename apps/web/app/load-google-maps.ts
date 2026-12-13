declare global {
  interface Window {
    jagahMapsReady?: () => void;
    gm_authFailure?: () => void;
  }
}

export const mapsAuthFailure = "jagah-maps-auth-failure";
let request: Promise<void> | undefined;
let authenticationFailed = false;

export function loadGoogleMaps(key: string): Promise<void> {
  if (authenticationFailed) return Promise.reject(new Error("Google Maps authentication failed"));
  if (request) return request;

  request = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const url = new URL("https://maps.googleapis.com/maps/api/js");
    url.search = new URLSearchParams({
      key,
      loading: "async",
      callback: "jagahMapsReady",
      region: "IN",
      v: "weekly",
    }).toString();
    script.src = url.toString();
    script.async = true;

    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Google Maps could not load"));
    }

    const timeout = window.setTimeout(fail, 12000);
    script.onerror = fail;
    window.jagahMapsReady = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    window.gm_authFailure = () => {
      authenticationFailed = true;
      fail();
      window.dispatchEvent(new Event(mapsAuthFailure));
    };
    document.head.append(script);
  });
  return request;
}
