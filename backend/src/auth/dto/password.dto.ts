import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from './new-password';

/** PUT /api/auth/password: one's own password. The current one is asked again, even with an open session. */
export class ChangePasswordDto {
  @IsString() @IsNotEmpty({ message: 'currentPassword is required' }) @MaxLength(200)
  currentPassword!: string;

  @IsNewPassword()
  newPassword!: string;
}

/** POST /api/operators/users/:id/password: a temporary password given by an admin, changed at the next sign-in. */
export class TemporaryPasswordDto {
  @IsNewPassword()
  password!: string;
}
