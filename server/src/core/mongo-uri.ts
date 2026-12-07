// Helpers for MongoDB connection strings that are printed or checked by the
// seed scripts.

const URI_PATTERN = /^mongodb(\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/;

// Hides the user name and password of a connection string before it is logged.
export function redactMongoUri(uri: string): string {
  return uri.replace(/^(mongodb(?:\+srv)?:\/\/)[^@/]*@/, '$1***@');
}

// True when every host is this machine or a single-label name such as a
// docker-compose service ("mongo"). mongodb+srv:// always resolves a remote
// cluster through DNS (MongoDB Atlas), and any dotted host or IP address other
// than the loopback is treated as remote too.
export function isLocalMongoUri(uri: string): boolean {
  const match = URI_PATTERN.exec(uri);
  if (!match || match[1]) return false;
  return match[2].split(',').every((hostPort) => {
    const host = hostPort
      .replace(/:\d+$/, '')
      .replace(/^\[(.*)\]$/, '$1')
      .toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || !/[.:]/.test(host);
  });
}
