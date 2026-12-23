import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerException,
  ThrottlerGuard,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import { ThrottleByUser } from './videos-throttle';

const LIMIT = 2;

class Routes {
  @ThrottleByUser(LIMIT)
  limited(this: void): void {}
}

describe('ThrottleByUser', () => {
  let storage: ThrottlerStorageService;
  let guard: ThrottlerGuard;

  const requestFrom = (userId: string): ExecutionContext => {
    const request = { ip: '10.0.0.1', headers: {}, user: { sub: userId } };
    return {
      getClass: () => Routes,
      getHandler: () => Routes.prototype.limited,
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ header: jest.fn() }),
      }),
    } as unknown as ExecutionContext;
  };

  beforeEach(async () => {
    storage = new ThrottlerStorageService();
    // A global limit lower than the route one, which the route has to replace
    guard = new ThrottlerGuard(
      [{ ttl: 60_000, limit: 1 }],
      storage,
      new Reflector(),
    );
    await guard.onModuleInit();
  });

  afterEach(() => storage.onApplicationShutdown());

  it('should block a user who passes the limit of the route', async () => {
    for (let call = 0; call < LIMIT; call++) {
      await expect(guard.canActivate(requestFrom('user-a'))).resolves.toBe(
        true,
      );
    }

    await expect(guard.canActivate(requestFrom('user-a'))).rejects.toThrow(
      ThrottlerException,
    );
  });

  it('should count each user separately on the same IP', async () => {
    for (let call = 0; call < LIMIT; call++) {
      await guard.canActivate(requestFrom('user-a'));
    }

    await expect(guard.canActivate(requestFrom('user-b'))).resolves.toBe(true);
  });
});
