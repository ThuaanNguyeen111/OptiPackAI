import { Redirect, type Href } from 'expo-router';
import { useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { tabsFor } from '@/features/home/tabs';

/** Vào app: mở tab đầu tiên của vai trò. */
export default function AppIndex(): React.JSX.Element | null {
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);
  if (!user) return null;
  const [first] = tabsFor(user.role, features ?? defaultFeaturesFor(user.role));
  return <Redirect href={`/(app)/(tabs)/${first}` as Href} />;
}
