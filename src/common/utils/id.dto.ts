import { Transform } from 'class-transformer';

/** Database ids are big integers, sent as digit strings ("42"). */
export const ID_PATTERN = /^\d{1,18}$/;
export const ID_MESSAGE = 'must be an id (digits)';

/** Accept 42 as well as "42" from clients. */
export const IdString = () =>
  Transform(({ value }) => (typeof value === 'number' ? String(value) : value));
