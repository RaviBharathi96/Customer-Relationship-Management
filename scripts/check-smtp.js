import '../lib/db.js';
import {verifyMailTransport} from '../lib/mail.js';
try {await verifyMailTransport();console.log('SMTP TLS/authentication handshake verified. This does not prove mailbox delivery, DNS alignment or spam placement.');}
catch {console.error('SMTP is missing or its verified connection failed. Configure it privately; do not paste credentials into logs or chat.');process.exitCode=1;}
