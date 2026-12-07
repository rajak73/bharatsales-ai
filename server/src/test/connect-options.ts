import * as os from 'os';
import type { ConnectOptions } from 'mongoose';

/**
 * Options for every connection a spec opens. MongoDB driver 7.9 loads its `os`
 * adapter with a dynamic `import()`, which Jest's CommonJS sandbox rejects
 * ("A dynamic import callback was invoked without --experimental-vm-modules").
 * The handshake then goes out without client metadata and the server refuses
 * it ("Missing required sub-document 'driver'"). Passing `os` in directly skips
 * that import. The real server runs outside Jest and does not need this.
 */
export const TEST_CONNECT_OPTIONS = { runtimeAdapters: { os } } satisfies ConnectOptions;
