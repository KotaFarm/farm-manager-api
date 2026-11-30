import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';

/** Run a DTO through the same transform + validation the API uses. */
export async function check<T extends object>(cls: ClassConstructor<T>, plain: object) {
  const instance = plainToInstance(cls, plain);
  const errors = await validate(instance, { whitelist: true });
  return { instance, errors, properties: errors.map((e) => e.property) };
}
