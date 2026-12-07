import { assertSeedTargetAllowed } from './seed';

describe('assertSeedTargetAllowed', () => {
  const original = process.env.SEED_ALLOW_REMOTE;
  afterEach(() => {
    if (original === undefined) delete process.env.SEED_ALLOW_REMOTE;
    else process.env.SEED_ALLOW_REMOTE = original;
  });

  it('allows a local database', () => {
    delete process.env.SEED_ALLOW_REMOTE;
    expect(() => assertSeedTargetAllowed('mongodb://localhost:27017/bharatsales?replicaSet=rs0')).not.toThrow();
    expect(() => assertSeedTargetAllowed('mongodb://mongo:27017/bharatsales')).not.toThrow();
  });

  it('refuses a remote database without printing its password', () => {
    delete process.env.SEED_ALLOW_REMOTE;
    const uri = 'mongodb+srv://admin:s3cret@cluster0.abcd.mongodb.net/bharatsales';
    let message = '';
    try {
      assertSeedTargetAllowed(uri);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('SEED_ALLOW_REMOTE=true');
    expect(message).toContain('mongodb+srv://***@cluster0.abcd.mongodb.net/bharatsales');
    expect(message).not.toContain('s3cret');
  });

  it('allows a remote database only when SEED_ALLOW_REMOTE=true', () => {
    process.env.SEED_ALLOW_REMOTE = 'true';
    expect(() => assertSeedTargetAllowed('mongodb://db.example.com:27017/scratch')).not.toThrow();
    process.env.SEED_ALLOW_REMOTE = '1';
    expect(() => assertSeedTargetAllowed('mongodb://db.example.com:27017/scratch')).toThrow();
  });
});
