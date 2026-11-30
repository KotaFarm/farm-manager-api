import { vi, type Mock } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';

/**
 * A stand-in PrismaService: every `prisma.<model>.<method>` is a vi.fn(),
 * created on first use. `prisma.$transaction` / `$connect` work the same way.
 */
export type PrismaMock = Record<string, Record<string, Mock>> & {
  $transaction: Mock;
};

export function mockPrisma(): PrismaMock {
  const models: Record<string, unknown> = {};
  return new Proxy(models, {
    get(target, key: string) {
      if (key.startsWith('$')) return (target[key] ??= vi.fn());
      return (target[key] ??= new Proxy({} as Record<string, Mock>, {
        get(fns, fn: string) {
          return (fns[fn] ??= vi.fn());
        },
      }));
    },
  }) as unknown as PrismaMock;
}

/** An ExecutionContext around a fake HTTP request (and optional response). */
export function httpContext(
  req: unknown,
  res: unknown = {},
  handler: () => void = () => undefined,
  cls: unknown = class {},
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getHandler: () => handler,
    getClass: () => cls,
  } as unknown as ExecutionContext;
}
