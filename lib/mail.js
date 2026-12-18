import nodemailer from 'nodemailer';
function transport() {
 if(!process.env.SMTP_URL||!process.env.MAIL_FROM) throw new Error('Email delivery is not configured.');
 const url=new URL(process.env.SMTP_URL),production=process.env.NODE_ENV==='production';
 return nodemailer.createTransport({
  host:url.hostname,port:Number(url.port||(url.protocol==='smtps:'?465:587)),secure:url.protocol==='smtps:',
  ...(url.username?{auth:{user:decodeURIComponent(url.username),pass:decodeURIComponent(url.password)}}:{}),
  requireTLS:production||url.searchParams.get('requireTLS')==='true',
  tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
  connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,
  logger:false,debug:false,
 });
}
export async function verifyMailTransport() {
 try {await transport().verify();}
 catch {throw new Error('SMTP verification failed. Check the protected SMTP configuration, TLS certificates and provider account.');}
}
export async function sendMail(to,subject,text) {
 try {await transport().sendMail({from:process.env.MAIL_FROM,to,subject,text});}
 catch {throw new Error('Email delivery failed. Try again or contact your administrator.');}
}
