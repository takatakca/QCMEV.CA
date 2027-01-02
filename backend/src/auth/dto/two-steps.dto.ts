import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Every change of the two-step sign-in asks for the password again, even with an open session. */
export class PasswordAgainDto {
  @IsString() @IsNotEmpty({ message: 'currentPassword is required' }) @MaxLength(200)
  currentPassword!: string;
}

/** PUT /api/auth/two-steps: the first code, which proves that the application has read the secret. */
export class TurnOnTwoStepsDto {
  @IsString() @MaxLength(2000)
  ticket!: string;

  @Matches(/^\s*\d{3}\s?\d{3}\s*$/, { message: 'code must be 6 digits' })
  code!: string;
}

/** POST /api/auth/login/code: a code of the application, or a recovery code. */
export class LoginCodeDto {
  @IsString() @MaxLength(2000)
  ticket!: string;

  @IsString() @IsNotEmpty() @MaxLength(30)
  code!: string;

  /** Not to be asked again on this browser, for 30 days. */
  @IsOptional() @IsBoolean()
  remember?: boolean;
}
