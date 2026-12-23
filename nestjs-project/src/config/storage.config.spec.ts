import storageConfig from './storage.config';

describe('storageConfig', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {};
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('should read every value from the environment', () => {
    Object.assign(process.env, {
      STORAGE_ENDPOINT: 'http://internal:9000',
      STORAGE_PUBLIC_ENDPOINT: 'https://cdn.example.com',
      STORAGE_REGION: 'sa-east-1',
      STORAGE_BUCKET: 'bucket',
      STORAGE_ACCESS_KEY_ID: 'key',
      STORAGE_SECRET_ACCESS_KEY: 'secret',
      STORAGE_CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    });

    expect(storageConfig()).toEqual({
      endpoint: 'http://internal:9000',
      publicEndpoint: 'https://cdn.example.com',
      region: 'sa-east-1',
      bucket: 'bucket',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      corsAllowedOrigins: ['https://app.example.com'],
    });
  });

  it('should fall back to the Docker Compose defaults', () => {
    expect(storageConfig()).toMatchObject({
      endpoint: 'http://storage:8333',
      publicEndpoint: 'http://localhost:8333',
      region: 'us-east-1',
      bucket: 'streamtube-videos',
      corsAllowedOrigins: ['http://localhost:3001'],
    });
  });

  it('should split the allowed origins list, ignoring blanks', () => {
    process.env.STORAGE_CORS_ALLOWED_ORIGINS =
      'http://localhost:3001, https://app.example.com,';

    expect(storageConfig().corsAllowedOrigins).toEqual([
      'http://localhost:3001',
      'https://app.example.com',
    ]);
  });
});
