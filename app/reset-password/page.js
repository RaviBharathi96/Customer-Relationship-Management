import PasswordForm from '../components/password-form.js';
export const dynamic='force-dynamic';
export default function ResetPassword() {return <PasswordForm reset local={process.env.AUTH_LOCAL_DEVELOPMENT==='true'&&process.env.NODE_ENV!=='production'}/>;}
