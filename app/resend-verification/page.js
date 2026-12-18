import { redirect } from 'next/navigation';
import ResendVerificationForm from '../components/resend-verification-form.js';

export const dynamic='force-dynamic';

export default function ResendVerification() {
  if (process.env.AUTH_LOCAL_DEVELOPMENT==='true' && process.env.NODE_ENV!=='production') redirect('/login');
  return <ResendVerificationForm/>;
}
