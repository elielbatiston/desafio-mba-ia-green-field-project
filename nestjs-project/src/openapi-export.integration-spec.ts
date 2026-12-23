import { execFile } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

interface Schema {
  $ref?: string;
  type?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
}

interface Operation {
  parameters?: Record<string, unknown>[];
  requestBody?: { content: Record<string, { schema: Schema }> };
}

describe('exportSpec (integration)', () => {
  let outputPath: string;
  let document: Record<string, unknown>;

  const operations = () =>
    Object.entries(
      document.paths as Record<string, Record<string, Operation>>,
    ).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, operation]) => ({
        route: `${method.toUpperCase()} ${path}`,
        operation,
      })),
    );

  const componentSchemas = () =>
    (document.components as { schemas: Record<string, Schema> }).schemas;

  const resolve = (schema: Schema): Schema =>
    schema.$ref
      ? componentSchemas()[schema.$ref.replace('#/components/schemas/', '')]
      : schema;

  // Lists every object schema reachable from `schema` that has no properties.
  const emptyObjects = (schema: Schema, location: string): string[] => {
    const target = resolve(schema);
    if (target.allOf) {
      return target.allOf.flatMap((part) => emptyObjects(part, location));
    }
    if (target.items) return emptyObjects(target.items, `${location}[]`);
    if (!target.properties && target.type && target.type !== 'object') {
      return [];
    }
    const entries = Object.entries(target.properties ?? {});
    if (entries.length === 0) return [location];
    return entries.flatMap(([name, property]) =>
      emptyObjects(property, `${location}.${name}`),
    );
  };

  // The CLI plugin does not run inside Jest, so the script runs on its own.
  beforeAll(async () => {
    outputPath = join(tmpdir(), `openapi-test-${Date.now()}.json`);
    await promisify(execFile)(
      'npm',
      ['run', 'openapi:export', '--', outputPath],
      { cwd: join(__dirname, '..') },
    );
    document = JSON.parse(readFileSync(outputPath, 'utf-8')) as Record<
      string,
      unknown
    >;
  }, 60_000);

  afterAll(() => rmSync(outputPath, { force: true }));

  it('describes the properties of every request body, nested ones included', () => {
    const bodies = operations().flatMap(({ route, operation }) =>
      Object.values(operation.requestBody?.content ?? {}).map(({ schema }) => ({
        route,
        schema,
      })),
    );

    expect(bodies.length).toBeGreaterThan(0);
    expect(
      bodies.flatMap(({ route, schema }) => emptyObjects(schema, route)),
    ).toEqual([]);
  });

  it('requires the token query parameter on GET /auth/confirm-email', () => {
    const confirmEmail = operations().find(
      ({ route }) => route === 'GET /auth/confirm-email',
    );

    expect(confirmEmail?.operation.parameters).toContainEqual(
      expect.objectContaining({ name: 'token', in: 'query', required: true }),
    );
  });

  it('declares the RegisterDto limits', () => {
    expect(componentSchemas()['RegisterDto']).toMatchObject({
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 8, maxLength: 128 },
      },
    });
  });

  it('declares the InitiateUploadDto limits', () => {
    expect(componentSchemas()['InitiateUploadDto']).toMatchObject({
      required: ['filename', 'content_type', 'size_bytes'],
      properties: {
        filename: { type: 'string', minLength: 1, maxLength: 255 },
        content_type: { type: 'string', enum: ['video/mp4', 'video/webm'] },
        size_bytes: { type: 'number', minimum: 1, maximum: 10737418240 },
      },
    });
  });

  it('exports a valid OpenAPI 3.x document', () => {
    expect(document.openapi).toMatch(/^3\./);
  });

  it('sets info.title to "StreamTube API"', () => {
    const info = document.info as Record<string, unknown>;
    expect(info.title).toBe('StreamTube API');
  });

  it('sets info.version to "1.0"', () => {
    const info = document.info as Record<string, unknown>;
    expect(info.version).toBe('1.0');
  });

  it('includes access-token Bearer security scheme', () => {
    const components = document.components as Record<string, unknown>;
    const schemes = components.securitySchemes as Record<
      string,
      Record<string, unknown>
    >;
    expect(schemes['access-token']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
  });

  it('includes non-empty components.schemas from DTO inference', () => {
    const components = document.components as Record<string, unknown>;
    const schemas = components.schemas as Record<string, unknown>;
    expect(Object.keys(schemas).length).toBeGreaterThan(0);
  });

  it('includes ApiErrorEnvelope schema with expected properties', () => {
    const components = document.components as Record<string, unknown>;
    const schemas = components.schemas as Record<
      string,
      Record<string, unknown>
    >;
    expect(schemas['ApiErrorEnvelope']).toBeDefined();
    const props = schemas['ApiErrorEnvelope'].properties as Record<
      string,
      unknown
    >;
    expect(props).toHaveProperty('statusCode');
    expect(props).toHaveProperty('error');
    expect(props).toHaveProperty('message');
    expect(props).toHaveProperty('code');
  });

  it('has at least one path with a 401 response referencing ApiErrorEnvelope', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const apiErrorRef = '#/components/schemas/ApiErrorEnvelope';

    const hasRef = Object.values(paths).some((methods) =>
      Object.values(methods).some((operation) => {
        const responses = operation.responses as Record<
          string,
          Record<string, unknown>
        >;
        const r401 = responses?.['401'];
        if (!r401) return false;
        const content = r401.content as Record<string, Record<string, unknown>>;
        const jsonContent = content?.['application/json'];
        const schema = jsonContent?.schema as Record<string, unknown>;
        return schema?.['$ref'] === apiErrorRef;
      }),
    );

    expect(hasRef).toBe(true);
  });

  it('protected auth endpoints include access-token security requirement', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const protectedPaths = [
      { path: '/auth/logout', method: 'post' },
      { path: '/auth/me', method: 'get' },
    ];

    for (const { path, method } of protectedPaths) {
      const operation = paths[path]?.[method];
      expect(operation).toBeDefined();
      const security = operation?.security as Array<Record<string, unknown>>;
      expect(security).toBeDefined();
      expect(security.some((req) => 'access-token' in req)).toBe(true);
    }
  });

  it('all auth endpoints have a non-empty summary', () => {
    const paths = document.paths as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const authPaths = Object.entries(paths).filter(([p]) =>
      p.startsWith('/auth/'),
    );

    expect(authPaths.length).toBeGreaterThan(0);

    for (const [, methods] of authPaths) {
      for (const operation of Object.values(methods)) {
        expect(typeof operation.summary).toBe('string');
        expect((operation.summary as string).length).toBeGreaterThan(0);
      }
    }
  });
});
