import PasswordForm from '../components/password-form.js';
export const dynamic='force-dynamic';
export default function ForgotPassword() {return <PasswordForm local={process.env.AUTH_LOCAL_DEVELOPMENT==='true'&&process.env.NODE_ENV!=='production'}/>;}
