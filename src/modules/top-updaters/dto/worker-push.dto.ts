import { IsIn, IsString, Matches, MaxLength } from 'class-validator';
import { EXPO_TOKEN } from '../../notifications/dto/push-device.dto';

/** A worker's phone for the weekly "your week" message. */
export class WorkerPushDto {
  /** This phone's Expo push token (from expo-notifications). */
  @IsString()
  @MaxLength(200)
  @Matches(EXPO_TOKEN, { message: 'Not a phone notification address' })
  token!: string;

  @IsIn(['ios', 'android'])
  platform!: 'ios' | 'android';
}
