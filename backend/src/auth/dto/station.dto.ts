import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { PIN_FORM } from '../pin';

/** Minutes without a touch before « Qui sert ? » comes back. 0: never. */
export const LOCK_MINUTES = [0, 1, 2, 5, 15, 30] as const;

/** POST /api/stations: this browser. */
export class AddStationDto {
  @IsString() @MinLength(1) @MaxLength(60)
  name!: string;

  @IsOptional() @IsIn(LOCK_MINUTES)
  lockMinutes?: number;
}

/** PUT /api/stations/:id */
export class ChangeStationDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  name?: string;

  @IsOptional() @IsIn(LOCK_MINUTES)
  lockMinutes?: number;
}

/** POST /api/stations/sign-in */
export class PinSignInDto {
  @IsUUID('4')
  userId!: string;

  @Matches(PIN_FORM, { message: 'pin must be 4 to 8 digits' })
  pin!: string;
}

/** PUT /api/auth/pin */
export class ChoosePinDto {
  @IsString() @MaxLength(200)
  currentPassword!: string;

  @Matches(PIN_FORM, { message: 'pin must be 4 to 8 digits' })
  pin!: string;
}
