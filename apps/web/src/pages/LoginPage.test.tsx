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

  it('switches to mobile number and PIN, keeps only digits in the PIN, and the phone remembers the way', () => {
    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with mobile number and PIN' }));
    const button = screen.getByRole('button', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '0300 1234567' } });
    const pin = screen.getByLabelText(/PIN/) as HTMLInputElement;
    fireEvent.change(pin, { target: { value: '48a29' } });
    expect(pin.value).toBe('4829');
    expect(pin.maxLength).toBe(6);
    expect(button).toBeEnabled();
    expect(localStorage.getItem('wfp.signin.way')).toBe('pin');
    cleanup();
    renderLogin();
    expect(screen.getByLabelText('Mobile number')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with User ID and password' }));
    expect(screen.getByPlaceholderText('User ID')).toBeTruthy();
    expect(localStorage.getItem('wfp.signin.way')).toBe('password');
  });
});
