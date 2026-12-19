import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { LoginPage } from './LoginPage';

const renderLogin = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <AuthProvider><LoginPage /></AuthProvider>
  </QueryClientProvider>,
);

afterEach(cleanup);

describe('sign-in page', () => {
  it('enables Sign in only with a User ID and a password (its length is checked when it is set, not here)', () => {
    renderLogin();
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('User ID'), { target: { value: 'owner' } });
    fireEvent.change(screen.getByPlaceholderText(/Password/), { target: { value: 'any-password' } });
    expect(button).toBeEnabled();
  });
});
