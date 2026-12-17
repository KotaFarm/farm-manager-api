import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Expo push tokens look like ExponentPushToken[xxxx] (older: ExpoPushToken[xxxx]). */
export const EXPO_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_\-]+\]$/;

export class PushDeviceDto {
  /** This phone's Expo push token (from expo-notifications). */
  @IsString()
  @MaxLength(200)
  @Matches(EXPO_TOKEN, { message: 'Not a phone notification address' })
  token!: string;

  @IsIn(['ios', 'android'])
  platform!: 'ios' | 'android';

  /** Tell this phone about new harvests. Left out: unchanged (on for a new phone). */
  @IsOptional()
  @IsBoolean()
  harvests?: boolean;

  /** Tell this phone about new sales. Left out: unchanged (on for a new phone). */
  @IsOptional()
  @IsBoolean()
  sales?: boolean;

  /** Tell this phone when an expense is added, changed or deleted (Owners and Managers). Left out: unchanged (on for a new phone). */
  @IsOptional()
  @IsBoolean()
  expenses?: boolean;
}
