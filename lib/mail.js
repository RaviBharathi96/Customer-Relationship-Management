import nodemailer from 'nodemailer';

export async function sendMail(to, subject, text) {
  if(!process.env.SMTP_URL || !process.env.MAIL_FROM) throw new Error('Email delivery is not configured.');
  try {
    const transport=nodemailer.createTransport(process.env.SMTP_URL);
    await transport.sendMail({from:process.env.MAIL_FROM,to,subject,text});
  } catch { throw new Error('Email delivery failed. Try again or contact your administrator.'); }
}
