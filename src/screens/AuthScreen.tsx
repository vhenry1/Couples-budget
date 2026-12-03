import { Link } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { Button, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { colors } from '../components/theme';
import { useSignIn, useSignUp } from '../hooks/useSession';

export default function AuthScreen({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useSignIn();
  const signUp = useSignUp();
  const isUp = mode === 'sign-up';
  const action = isUp ? signUp : signIn;
  const ready = email.trim() && password.length >= 8 && (!isUp || name.trim());

  const submit = () => isUp
    ? signUp.mutate([email.trim(), password, name.trim()])
    : signIn.mutate([email.trim(), password]);

  return (
    <Screen>
      <Title>{isUp ? 'Create your account' : 'Welcome back'}</Title>
      <Muted>{isUp ? 'Each partner gets their own login.' : 'Sign in to your shared budget.'}</Muted>
      {isUp && <Field label="First name" value={name} onChangeText={setName} autoComplete="given-name" />}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry
        autoComplete={isUp ? 'new-password' : 'current-password'} placeholder={isUp ? 'At least 8 characters' : undefined} />
      <ErrorText error={action.error} />
      <Button title={isUp ? 'Sign up' : 'Sign in'} onPress={submit} disabled={!ready} loading={action.isPending} />
      <Link href={isUp ? '/sign-in' : '/sign-up'} replace>
        <Text style={{ color: colors.primary, fontSize: 16, textAlign: 'center' }}>
          {isUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </Text>
      </Link>
    </Screen>
  );
}
