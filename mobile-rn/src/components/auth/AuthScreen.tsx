import type { ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';

/** Khung chung của các màn đăng nhập / quên mật khẩu: logo + thẻ giữa màn, cuộn được khi bàn phím mở. */
export function AuthScreen({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <SafeAreaView className="flex-1">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerClassName="grow justify-center gap-6 px-5 py-8"
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-row items-center justify-center gap-2.5">
            <Image
              source={require('../../../assets/brand/optipack-mark.png')}
              style={{ width: 36, height: 36, borderRadius: 8 }}
            />
            <Text className="font-bold text-xl">OptiPackAI</Text>
          </View>
          <Card padded className="w-full max-w-[440px] gap-4 self-center shadow-sm">
            {children}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function AuthTitle({ title, lead }: { title: string; lead?: string }): React.JSX.Element {
  return (
    <View className="gap-1">
      <Text className="font-semibold text-2xl">{title}</Text>
      {lead ? <Text className="text-ink-muted">{lead}</Text> : null}
    </View>
  );
}
