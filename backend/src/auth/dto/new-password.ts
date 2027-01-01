import { registerDecorator, ValidationOptions } from 'class-validator';

export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt reads 72 bytes and ignores the rest without saying so: a longer password would open with its end wrong. */
export const MAX_PASSWORD_BYTES = 72;

export const passwordRule = `12 characters or more, and at most ${MAX_PASSWORD_BYTES} bytes (an accented letter counts for two)`;
export const isNewPassword = (v: unknown): v is string => typeof v === 'string' && v.length >= MIN_PASSWORD_LENGTH && Buffer.byteLength(v, 'utf8') <= MAX_PASSWORD_BYTES;

/** A password being chosen (sign-up, new user, change): one rule everywhere. */
export function IsNewPassword(options?: ValidationOptions) {
  return (target: object, propertyName: string): void =>
    registerDecorator({
      name: 'isNewPassword',
      target: target.constructor,
      propertyName,
      options,
      validator: { validate: isNewPassword, defaultMessage: (args) => `${args?.property ?? 'password'}: ${passwordRule}` },
    });
}
