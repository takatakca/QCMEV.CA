import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

/** PUT /api/auth/password: one's own password. The current one is asked again, even with an open session. */
export class ChangePasswordDto {
  @IsString() @IsNotEmpty({ message: 'currentPassword is required' }) @MaxLength(200)
  currentPassword!: string;

  @IsString() @MinLength(12, { message: 'newPassword must be at least 12 characters' }) @MaxLength(200)
  newPassword!: string;
}

/** POST /api/operators/users/:id/password: a temporary password given by an admin, changed at the next sign-in. */
export class TemporaryPasswordDto {
  @IsString() @MinLength(12, { message: 'password must be at least 12 characters' }) @MaxLength(200)
  password!: string;
}
