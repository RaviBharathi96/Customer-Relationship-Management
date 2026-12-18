import AuthForm from '../components/auth-form.js';
export const dynamic='force-dynamic';
export default async function Login({searchParams}) {
  const {error}=await searchParams;
  const local=process.env.AUTH_LOCAL_DEVELOPMENT==='true'&&process.env.NODE_ENV!=='production';
  return <AuthForm local={local} verificationFailed={!local&&['TOKEN_EXPIRED','INVALID_TOKEN','USER_NOT_FOUND','INVALID_USER'].includes(error)}/>;
}
