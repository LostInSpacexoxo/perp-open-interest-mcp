// Preloaded only in test children. No DNS or sockets outside the loopback fixture.
import { Socket } from "node:net";
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (options.host !== "127.0.0.1")
    throw Error("Non-loopback connection denied");
  return connect.apply(this, args);
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const { hostname, pathname, search } = new URL(url);
  return nativeFetch(
    "http://127.0.0.1:" +
      process.env.FIXTURE_PORT +
      "/" +
      hostname +
      pathname +
      search,
    init,
  );
};
