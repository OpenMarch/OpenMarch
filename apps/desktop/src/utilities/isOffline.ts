/**
 * The browser is sure there's no connection. It can be on a network with no
 * internet and still not say so, so a request that fails counts too.
 */
export const isOffline = () => navigator.onLine === false;
