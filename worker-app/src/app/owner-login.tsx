import { Redirect } from 'expo-router';

/** Old address of the owner sign-in: everyone signs in on the start screen now. */
export default function OwnerLoginScreen() {
  return <Redirect href="/start" />;
}
