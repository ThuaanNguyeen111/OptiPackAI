import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { ROLE_LABELS } from '@/features/auth/auth-models';
import { authStore, useAuth } from '@/features/auth/auth-store';

/** Tài khoản: thông tin người dùng, đổi mật khẩu, đăng xuất. */
export default function ProfileScreen(): React.JSX.Element | null {
  const user = useAuth((s) => s.user);
  const [leaving, setLeaving] = useState(false);
  if (!user) return null;
  return (
    <ScrollView contentContainerClassName="gap-4 p-4">
      <Card padded className="gap-3">
        <View className="gap-1">
          <CardTitle>{user.name}</CardTitle>
          <CardDescription>{user.email}</CardDescription>
        </View>
        <View className="self-start rounded-sm bg-primary-soft px-2 py-1">
          <Text className="font-medium text-primary">{ROLE_LABELS[user.role]}</Text>
        </View>
      </Card>
      <Button variant="secondary" onPress={() => router.push('/change-password')}>
        Đổi mật khẩu
      </Button>
      <Button
        variant="danger"
        loading={leaving}
        onPress={async () => {
          setLeaving(true);
          await authStore.getState().logout();
        }}
      >
        Đăng xuất
      </Button>
    </ScrollView>
  );
}
