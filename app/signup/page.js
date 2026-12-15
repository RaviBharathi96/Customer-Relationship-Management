import AuthForm from '../components/auth-form.js';
export const dynamic='force-dynamic';
export default function Signup() {return <AuthForm signup local={process.env.AUTH_LOCAL_DEVELOPMENT==='true'&&process.env.NODE_ENV!=='production'}/>;}
