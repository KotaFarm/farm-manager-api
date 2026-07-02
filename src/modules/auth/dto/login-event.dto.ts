import { IsOptional, IsString, MaxLength } from 'class-validator';

export class LoginEventDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;
}
