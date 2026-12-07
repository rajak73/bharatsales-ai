import { isLocalMongoUri, redactMongoUri } from './mongo-uri';

describe('redactMongoUri', () => {
  it('hides the credentials and keeps the rest', () => {
    expect(redactMongoUri('mongodb+srv://admin:s3cret@cluster0.abcd.mongodb.net/bharatsales?retryWrites=true'))
      .toBe('mongodb+srv://***@cluster0.abcd.mongodb.net/bharatsales?retryWrites=true');
    expect(redactMongoUri('mongodb://user:p%40ss@db1:27017,db2:27017/app'))
      .toBe('mongodb://***@db1:27017,db2:27017/app');
  });

  it('leaves connection strings without credentials unchanged', () => {
    expect(redactMongoUri('mongodb://localhost:27017/bharatsales')).toBe('mongodb://localhost:27017/bharatsales');
  });
});

describe('isLocalMongoUri', () => {
  it.each([
    'mongodb://localhost:27017/bharatsales',
    'mongodb://127.0.0.1:27017/?replicaSet=rs0',
    'mongodb://[::1]:27017/bharatsales',
    'mongodb://mongo:27017/bharatsales?replicaSet=rs0',
    'mongodb://user:pass@localhost/bharatsales',
  ])('treats %s as local', (uri) => {
    expect(isLocalMongoUri(uri)).toBe(true);
  });

  it.each([
    'mongodb+srv://admin:pass@cluster0.abcd.mongodb.net/bharatsales',
    'mongodb+srv://localhost/bharatsales',
    'mongodb://db.example.com:27017/bharatsales',
    'mongodb://10.0.0.5:27017/bharatsales',
    'mongodb://localhost:27017,db2.example.com:27017/app',
    'not a connection string',
  ])('treats %s as remote', (uri) => {
    expect(isLocalMongoUri(uri)).toBe(false);
  });
});
