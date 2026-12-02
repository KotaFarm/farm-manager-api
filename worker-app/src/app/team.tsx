import { Redirect } from 'expo-router';

/** Old address of the Team tab: its screens now live under More. */
export default function TeamRedirect() {
  return <Redirect href="/more" />;
}
