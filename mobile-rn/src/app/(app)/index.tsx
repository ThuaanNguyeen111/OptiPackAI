import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/auth-store';
import { defaultFeaturesFor } from '@/features/auth/role-permissions';
import { workTabsFor } from '@/features/home/tabs';
import { requestWeb } from '@/features/web/web-store';

/** Vào app: mở tab việc đầu tiên của vai trò (tab web thì mở đúng trang của tab đó). */
export default function AppIndex(): React.JSX.Element | null {
  const user = useAuth((s) => s.user);
  const features = useAuth((s) => s.features);
  if (!user) return null;
  const [first] = workTabsFor(user.role, features ?? defaultFeaturesFor(user.role));
  if (!first) return <Redirect href="/menu" />;
  if (first.kind === 'native') return <Redirect href={`/${first.route}`} />;
  requestWeb(first.path);
  return <Redirect href="/web" />;
}
